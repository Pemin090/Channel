import {
  CleanedObservation,
  CleaningStatus,
  DataQualityAudit,
  PreprocessingConfig,
  PreprocessingResult,
  RawObservation,
} from '../types/analytics';

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (sorted[base + 1] !== undefined) {
    return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
  }
  return sorted[base];
}

export function preprocessDataset(
  rawInput: RawObservation[],
  config: PreprocessingConfig
): PreprocessingResult {
  const rawCount = rawInput.length;
  const missingCount = rawInput.filter((d) => d.value === null || !Number.isFinite(d.value)).length;

  // Step 1: Deduplication
  let duplicateCount = 0;
  let working: Array<{ timestamp: string; value: number | null; wasDeduplicated: boolean }> = [];

  if (config.deduplicate) {
    const grouped = new Map<string, number[]>();
    const order: string[] = [];
    for (const item of rawInput) {
      if (!grouped.has(item.timestamp)) {
        grouped.set(item.timestamp, []);
        order.push(item.timestamp);
      } else {
        duplicateCount++;
      }
      if (item.value !== null && Number.isFinite(item.value)) {
        grouped.get(item.timestamp)!.push(item.value);
      }
    }
    working = order.map((ts) => {
      const vals = grouped.get(ts)!;
      const hasDup = vals.length > 1;
      const mergedVal = vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
      return {
        timestamp: ts,
        value: mergedVal !== null ? Number(mergedVal.toFixed(4)) : null,
        wasDeduplicated: hasDup,
      };
    });
  } else {
    const seen = new Set<string>();
    for (const item of rawInput) {
      if (seen.has(item.timestamp)) duplicateCount++;
      seen.add(item.timestamp);
      working.push({
        timestamp: item.timestamp,
        value: item.value,
        wasDeduplicated: false,
      });
    }
  }

  // Step 2: Missing value handling
  let imputedCount = 0;
  let droppedCount = 0;
  const afterMissing: Array<{
    timestamp: string;
    rawValue: number | null;
    value: number;
    wasMissing: boolean;
    status: CleaningStatus;
  }> = [];

  if (config.imputation === 'drop') {
    for (const row of working) {
      if (row.value === null || !Number.isFinite(row.value)) {
        droppedCount++;
      } else {
        afterMissing.push({
          timestamp: row.timestamp,
          rawValue: row.value,
          value: row.value,
          wasMissing: false,
          status: row.wasDeduplicated ? 'deduplicated' : 'original',
        });
      }
    }
  } else {
    const validVals = working.map((w) => w.value).filter((v): v is number => v !== null && Number.isFinite(v));
    const globalMean = validVals.length > 0 ? validVals.reduce((a, b) => a + b, 0) / validVals.length : 0;

    for (let i = 0; i < working.length; i++) {
      const row = working[i];
      if (row.value !== null && Number.isFinite(row.value)) {
        afterMissing.push({
          timestamp: row.timestamp,
          rawValue: row.value,
          value: row.value,
          wasMissing: false,
          status: row.wasDeduplicated ? 'deduplicated' : 'original',
        });
        continue;
      }

      imputedCount++;
      let imputedVal = globalMean;

      if (config.imputation === 'ffill') {
        let prevIdx = i - 1;
        while (prevIdx >= 0 && working[prevIdx].value === null) prevIdx--;
        if (prevIdx >= 0 && working[prevIdx].value !== null) {
          imputedVal = working[prevIdx].value!;
        } else {
          let nextIdx = i + 1;
          while (nextIdx < working.length && working[nextIdx].value === null) nextIdx++;
          imputedVal = nextIdx < working.length && working[nextIdx].value !== null ? working[nextIdx].value! : globalMean;
        }
      } else if (config.imputation === 'linear') {
        let prevIdx = i - 1;
        while (prevIdx >= 0 && working[prevIdx].value === null) prevIdx--;
        let nextIdx = i + 1;
        while (nextIdx < working.length && working[nextIdx].value === null) nextIdx++;

        if (prevIdx >= 0 && nextIdx < working.length) {
          const v1 = working[prevIdx].value!;
          const v2 = working[nextIdx].value!;
          const ratio = (i - prevIdx) / (nextIdx - prevIdx);
          imputedVal = v1 + ratio * (v2 - v1);
        } else if (prevIdx >= 0) {
          imputedVal = working[prevIdx].value!;
        } else if (nextIdx < working.length) {
          imputedVal = working[nextIdx].value!;
        }
      } else if (config.imputation === 'rolling_mean') {
        const neighbors: number[] = [];
        for (let k = Math.max(0, i - 3); k <= Math.min(working.length - 1, i + 3); k++) {
          if (k !== i && working[k].value !== null && Number.isFinite(working[k].value)) {
            neighbors.push(working[k].value!);
          }
        }
        imputedVal = neighbors.length > 0 ? neighbors.reduce((a, b) => a + b, 0) / neighbors.length : globalMean;
      }

      afterMissing.push({
        timestamp: row.timestamp,
        rawValue: null,
        value: Number(imputedVal.toFixed(4)),
        wasMissing: true,
        status: 'imputed',
      });
    }
  }

  // Step 3: Outlier detection using detrended residuals so upward trends aren't falsely flagged!
  const n = afterMissing.length;
  const values = afterMissing.map((d) => d.value);
  let outlierCount = 0;

  // Compute simple linear baseline for detrended outlier scoring
  const meanX = n > 0 ? (n - 1) / 2 : 0;
  const meanY = n > 0 ? values.reduce((a, b) => a + b, 0) / n : 0;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (i - meanX) * (values[i] - meanY);
    den += (i - meanX) * (i - meanX);
  }
  const slope = den > 0 ? num / den : 0;
  const intercept = meanY - slope * meanX;
  const detrended = values.map((v, i) => v - (intercept + slope * i));

  const detrendedMedian = median(detrended);
  const absDevs = detrended.map((d) => Math.abs(d - detrendedMedian));
  const mad = median(absDevs) * 1.4826 || 1e-6;
  const detMean = detrended.reduce((a, b) => a + b, 0) / Math.max(1, n);
  const detStd = Math.sqrt(detrended.reduce((s, d) => s + (d - detMean) ** 2, 0) / Math.max(1, n)) || 1e-6;
  const sortedDet = [...detrended].sort((a, b) => a - b);
  const q1 = quantile(sortedDet, 0.25);
  const q3 = quantile(sortedDet, 0.75);
  const iqr = q3 - q1 || 1e-6;

  const afterOutliers = afterMissing.map((row, i) => {
    const dev = detrended[i];
    // Use robust modified z-score blended with standard z-score for reliability
    const robustZ = (dev - detrendedMedian) / mad;
    const zScore = Math.abs(robustZ) < 100 ? robustZ : (dev - detMean) / detStd;
    let isOutlier = false;

    if (config.outlierThreshold > 0) {
      if (config.outlierMethod === 'zscore') {
        isOutlier = Math.abs(zScore) > config.outlierThreshold;
      } else {
        const lowerFence = q1 - config.outlierThreshold * iqr;
        const upperFence = q3 + config.outlierThreshold * iqr;
        isOutlier = dev < lowerFence || dev > upperFence;
      }
    }

    let finalVal = row.value;
    let status: CleaningStatus = row.status;

    if (isOutlier) {
      outlierCount++;
      const trendAtI = intercept + slope * i;
      if (config.outlierAction === 'flag') {
        status = 'outlier_flagged';
      } else if (config.outlierAction === 'clip') {
        if (config.outlierMethod === 'zscore') {
          const cap = Math.sign(dev - detrendedMedian) * config.outlierThreshold * mad + detrendedMedian;
          finalVal = trendAtI + cap;
        } else {
          const lowerFence = q1 - config.outlierThreshold * iqr;
          const upperFence = q3 + config.outlierThreshold * iqr;
          const clampedDet = Math.min(upperFence, Math.max(lowerFence, dev));
          finalVal = trendAtI + clampedDet;
        }
        status = 'outlier_clipped';
      } else {
        // rolling_median of neighbors
        const neighbors: number[] = [];
        for (let k = Math.max(0, i - 3); k <= Math.min(n - 1, i + 3); k++) {
          if (k !== i) neighbors.push(values[k]);
        }
        finalVal = neighbors.length > 0 ? median(neighbors) : row.value;
        status = 'outlier_clipped';
      }
    }

    return {
      ...row,
      value: Number(finalVal.toFixed(4)),
      zScore: Number(zScore.toFixed(2)),
      isOutlier,
      status,
    };
  });

  // Step 4: Optional Moving Average Smoothing
  const w = config.smoothingWindow;
  const half = Math.floor(w / 2);

  const observations: CleanedObservation[] = afterOutliers.map((row, i) => {
    let smoothedVal = row.value;
    let status = row.status;

    if (w > 1) {
      const slice: number[] = [];
      for (let k = Math.max(0, i - half); k <= Math.min(afterOutliers.length - 1, i + half); k++) {
        slice.push(afterOutliers[k].value);
      }
      smoothedVal = slice.reduce((a, b) => a + b, 0) / slice.length;
      if (status === 'original') {
        status = 'smoothed';
      }
    }

    return {
      index: i,
      timestamp: row.timestamp,
      rawValue: row.rawValue,
      cleanedValue: Number(smoothedVal.toFixed(4)),
      status,
      zScore: row.zScore,
      isOutlier: row.isOutlier,
      wasMissing: row.wasMissing,
    };
  });

  // Audit statistics
  const cleanVals = observations.map((o) => o.cleanedValue);
  const cN = cleanVals.length;
  const mean = cN > 0 ? cleanVals.reduce((a, b) => a + b, 0) / cN : 0;
  const variance = cN > 0 ? cleanVals.reduce((s, v) => s + (v - mean) ** 2, 0) / cN : 0;
  const stdDev = Math.sqrt(variance);
  const skewness =
    cN > 2 && stdDev > 1e-9
      ? cleanVals.reduce((s, v) => s + ((v - mean) / stdDev) ** 3, 0) / cN
      : 0;

  const audit: DataQualityAudit = {
    rawCount,
    cleanedCount: cN,
    missingCount,
    imputedCount,
    droppedCount,
    duplicateCount,
    outlierCount,
    mean,
    stdDev,
    min: cN > 0 ? Math.min(...cleanVals) : 0,
    max: cN > 0 ? Math.max(...cleanVals) : 0,
    median: median(cleanVals),
    skewness,
  };

  return { observations, audit };
}
