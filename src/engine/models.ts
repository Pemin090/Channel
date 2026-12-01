import {
  CleanedObservation,
  EvaluationMetrics,
  FittedPoint,
  ForecastPoint,
  HistogramBin,
  ModelBenchmarkRow,
  ModelCoefficient,
  ModelConfig,
  ModelId,
  ModelRunResult,
} from '../types/analytics';

function zCritical(confidence: 0.8 | 0.9 | 0.95): number {
  if (confidence === 0.8) return 1.2816;
  if (confidence === 0.9) return 1.6449;
  return 1.96;
}

// Generate future timestamps continuing the series cadence
export function extrapolateTimestamps(lastTimestamp: string, horizon: number): string[] {
  const results: string[] = [];

  // Monthly YYYY-MM
  const ymMatch = /^(\d{4})-(\d{2})$/.exec(lastTimestamp);
  if (ymMatch) {
    let year = Number(ymMatch[1]);
    let month = Number(ymMatch[2]);
    for (let h = 1; h <= horizon; h++) {
      month++;
      if (month > 12) {
        month = 1;
        year++;
      }
      results.push(`${year}-${String(month).padStart(2, '0')}`);
    }
    return results;
  }

  // Daily YYYY-MM-DD
  const ymdMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(lastTimestamp);
  if (ymdMatch) {
    const base = new Date(`${lastTimestamp}T00:00:00Z`);
    if (!Number.isNaN(base.getTime())) {
      for (let h = 1; h <= horizon; h++) {
        const next = new Date(base.getTime() + h * 86400000);
        results.push(next.toISOString().slice(0, 10));
      }
      return results;
    }
  }

  // Numeric year or integer period
  if (/^\d+$/.test(lastTimestamp)) {
    const start = Number(lastTimestamp);
    for (let h = 1; h <= horizon; h++) {
      results.push(String(start + h));
    }
    return results;
  }

  for (let h = 1; h <= horizon; h++) {
    results.push(`T+${h}`);
  }
  return results;
}

// Solve linear system A * x = b using Gaussian elimination with partial pivoting
function solveLinearSystem(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let maxRow = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(M[row][col]) > Math.abs(M[maxRow][col])) {
        maxRow = row;
      }
    }
    [M[col], M[maxRow]] = [M[maxRow], M[col]];

    const pivot = Math.abs(M[col][col]) < 1e-12 ? 1e-12 : M[col][col];
    for (let row = col + 1; row < n; row++) {
      const factor = M[row][col] / pivot;
      for (let j = col; j <= n; j++) {
        M[row][j] -= factor * M[col][j];
      }
    }
  }

  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let sum = M[i][n];
    for (let j = i + 1; j < n; j++) {
      sum -= M[i][j] * x[j];
    }
    const diag = Math.abs(M[i][i]) < 1e-12 ? 1e-12 : M[i][i];
    x[i] = sum / diag;
  }
  return x;
}

// Fit OLS with small ridge regularization on design matrix X
function fitOLS(X: number[][], y: number[], ridge = 1e-6): number[] {
  const n = X.length;
  const p = X[0].length;
  const XtX: number[][] = Array.from({ length: p }, () => new Array(p).fill(0));
  const Xty: number[] = new Array(p).fill(0);

  for (let i = 0; i < n; i++) {
    for (let j = 0; j < p; j++) {
      Xty[j] += X[i][j] * y[i];
      for (let k = 0; k < p; k++) {
        XtX[j][k] += X[i][j] * X[i][k];
      }
    }
  }

  for (let j = 1; j < p; j++) {
    XtX[j][j] += ridge;
  }

  return solveLinearSystem(XtX, Xty);
}

function dot(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

function computeResidualHistogram(residuals: number[]): HistogramBin[] {
  if (residuals.length === 0) return [];
  const mean = residuals.reduce((a, b) => a + b, 0) / residuals.length;
  const std = Math.sqrt(residuals.reduce((s, r) => s + (r - mean) ** 2, 0) / residuals.length) || 1;
  const minR = Math.min(...residuals);
  const maxR = Math.max(...residuals);
  const span = maxR - minR || 1;
  const binCount = 9;
  const step = span / binCount;

  const bins: HistogramBin[] = [];
  for (let b = 0; b < binCount; b++) {
    const lo = minR + b * step;
    const hi = lo + step;
    const count = residuals.filter((r) =>
      b === binCount - 1 ? r >= lo && r <= hi + 1e-9 : r >= lo && r < hi
    ).length;
    const mid = (lo + hi) / 2;
    const pdf = (1 / (std * Math.sqrt(2 * Math.PI))) * Math.exp(-0.5 * ((mid - mean) / std) ** 2);
    const normalExpected = pdf * step * residuals.length;
    bins.push({
      label: mid.toFixed(1),
      min: lo,
      max: hi,
      count,
      normalExpected,
    });
  }
  return bins;
}

function computeMetrics(
  fitted: FittedPoint[],
  paramCount: number
): EvaluationMetrics {
  const train = fitted.filter((f) => !f.isTest);
  const test = fitted.filter((f) => f.isTest);

  const rmse = (arr: FittedPoint[]) =>
    arr.length > 0 ? Math.sqrt(arr.reduce((s, p) => s + p.residual ** 2, 0) / arr.length) : 0;

  const r2 = (arr: FittedPoint[]) => {
    if (arr.length < 2) return 0;
    const meanA = arr.reduce((s, p) => s + p.actual, 0) / arr.length;
    const ssTot = arr.reduce((s, p) => s + (p.actual - meanA) ** 2, 0);
    const ssRes = arr.reduce((s, p) => s + p.residual ** 2, 0);
    return ssTot > 1e-12 ? 1 - ssRes / ssTot : 0;
  };

  const evalSet = test.length > 0 ? test : train;
  const testRmse = rmse(evalSet);
  const trainRmse = rmse(train);
  const testMae =
    evalSet.length > 0
      ? evalSet.reduce((s, p) => s + Math.abs(p.residual), 0) / evalSet.length
      : 0;
  const nonZero = evalSet.filter((p) => Math.abs(p.actual) > 1e-6);
  const testMape =
    nonZero.length > 0
      ? (nonZero.reduce((s, p) => s + Math.abs(p.residual / p.actual), 0) / nonZero.length) * 100
      : 0;

  // Residual diagnostics over full fitted set
  const allRes = fitted.map((f) => f.residual);
  const n = allRes.length;
  const residualMean = n > 0 ? allRes.reduce((a, b) => a + b, 0) / n : 0;
  const residualStd =
    n > 1
      ? Math.sqrt(allRes.reduce((s, r) => s + (r - residualMean) ** 2, 0) / (n - 1))
      : 0;
  const residualSkewness =
    n > 2 && residualStd > 1e-9
      ? allRes.reduce((s, r) => s + ((r - residualMean) / residualStd) ** 3, 0) / n
      : 0;

  // Durbin-Watson statistic: sum((e_t - e_{t-1})^2) / sum(e_t^2)
  let dwNum = 0;
  let dwDen = 0;
  for (let i = 0; i < n; i++) {
    dwDen += allRes[i] ** 2;
    if (i > 0) dwNum += (allRes[i] - allRes[i - 1]) ** 2;
  }
  const durbinWatson = dwDen > 1e-12 ? dwNum / dwDen : 2;

  // AIC based on train RSS
  const trainSse = train.reduce((s, p) => s + p.residual ** 2, 0);
  const nTrain = Math.max(1, train.length);
  const aic = nTrain * Math.log(Math.max(1e-9, trainSse / nTrain)) + 2 * paramCount;

  return {
    trainRmse,
    testRmse,
    testMae,
    testMape,
    trainR2: r2(train),
    testR2: r2(evalSet),
    aic,
    durbinWatson,
    residualMean,
    residualStd,
    residualSkewness,
  };
}

interface InternalModelFit {
  modelName: string;
  shortLabel: string;
  equation: string;
  coefficients: ModelCoefficient[];
  paramCount: number;
  notes: string;
  predictAtHistory: (t: number) => number;
  predictFuture: (horizon: number, trainPlusTestValues: number[]) => number[];
}

function fitLinearModel(trainY: number[]): InternalModelFit {
  const n = trainY.length;
  const X = trainY.map((_, t) => [1, t]);
  const [b0, b1] = fitOLS(X, trainY, 0);

  return {
    modelName: 'Linear Regression (OLS)',
    shortLabel: 'Linear OLS',
    equation: `y(t) = ${b0.toFixed(3)} ${b1 >= 0 ? '+' : '-'} ${Math.abs(b1).toFixed(4)}·t`,
    coefficients: [
      { name: 'β₀ (Intercept)', value: b0, description: 'Baseline level at t = 0' },
      { name: 'β₁ (Slope)', value: b1, description: 'Average change per period' },
    ],
    paramCount: 2,
    notes: 'Captures global linear drift via ordinary least squares; assumes constant rate of change and no seasonality.',
    predictAtHistory: (t) => b0 + b1 * t,
    predictFuture: (horizon, fullY) =>
      Array.from({ length: horizon }, (_, h) => b0 + b1 * (fullY.length + h)),
  };
}

function fitPolynomialModel(trainY: number[], degree: 2 | 3 | 4): InternalModelFit {
  const n = Math.max(1, trainY.length - 1);
  // Normalize t to [0, 1] during matrix solve for numerical conditioning
  const features = (t: number) => {
    const u = t / n;
    const row = [1];
    for (let d = 1; d <= degree; d++) row.push(u ** d);
    return row;
  };
  const X = trainY.map((_, t) => features(t));
  const beta = fitOLS(X, trainY, 1e-7);

  const terms = beta.map((c, idx) =>
    idx === 0 ? c.toFixed(2) : `${c >= 0 ? '+' : '-'} ${Math.abs(c).toFixed(2)}·u^${idx}`
  );

  return {
    modelName: `Polynomial Regression (Deg ${degree})`,
    shortLabel: `Poly (d=${degree})`,
    equation: `y(u) = ${terms.join(' ')},  u = t / ${n}`,
    coefficients: beta.map((c, idx) => ({
      name: idx === 0 ? 'β₀ (Intercept)' : `β${idx} (u^${idx})`,
      value: c,
      description: idx === 0 ? 'Baseline level at start' : `Degree-${idx} curvature coefficient`,
    })),
    paramCount: degree + 1,
    notes: `Fits a degree-${degree} curve over normalized time. Watch test RMSE closely—higher degrees can extrapolate aggressively.`,
    predictAtHistory: (t) => dot(beta, features(t)),
    predictFuture: (horizon, fullY) =>
      Array.from({ length: horizon }, (_, h) => dot(beta, features(fullY.length + h))),
  };
}

function fitSeasonalFourierModel(trainY: number[], period: number): InternalModelFit {
  const P = Math.max(2, period);
  const features = (t: number) => [
    1,
    t,
    Math.sin((2 * Math.PI * t) / P),
    Math.cos((2 * Math.PI * t) / P),
    Math.sin((4 * Math.PI * t) / P),
    Math.cos((4 * Math.PI * t) / P),
  ];
  const X = trainY.map((_, t) => features(t));
  const beta = fitOLS(X, trainY, 1e-6);

  return {
    modelName: `Seasonal Harmonic Regression (P=${P})`,
    shortLabel: `Fourier (P=${P})`,
    equation: `y(t) = ${beta[0].toFixed(2)} ${beta[1] >= 0 ? '+' : '-'} ${Math.abs(beta[1]).toFixed(3)}·t + Σ harmonics(P=${P})`,
    coefficients: [
      { name: 'β₀ (Intercept)', value: beta[0], description: 'Deseasonalized baseline' },
      { name: 'β₁ (Trend)', value: beta[1], description: 'Secular slope per period' },
      { name: 'a₁ (sin 2πt/P)', value: beta[2], description: 'Fundamental sine amplitude' },
      { name: 'b₁ (cos 2πt/P)', value: beta[3], description: 'Fundamental cosine amplitude' },
      { name: 'a₂ (sin 4πt/P)', value: beta[4], description: '2nd harmonic sine amplitude' },
      { name: 'b₂ (cos 4πt/P)', value: beta[5], description: '2nd harmonic cosine amplitude' },
    ],
    paramCount: 6,
    notes: `Combines linear trend with 1st and 2nd Fourier seasonal harmonics (period = ${P}) to model repeating cyclical peaks.`,
    predictAtHistory: (t) => dot(beta, features(t)),
    predictFuture: (horizon, fullY) =>
      Array.from({ length: horizon }, (_, h) => dot(beta, features(fullY.length + h))),
  };
}

function runHoltWintersPass(
  series: number[],
  alpha: number,
  beta: number,
  gamma: number,
  period: number
): { fitted: number[]; level: number; trend: number; seasonals: number[]; useSeasonal: boolean } {
  const n = series.length;
  const useSeasonal = period >= 2 && n >= period * 2;

  if (!useSeasonal) {
    // Holt's Double Exponential Smoothing
    let level = series[0] ?? 0;
    let trend = n > 1 ? series[1] - series[0] : 0;
    const fitted: number[] = [level];
    for (let t = 1; t < n; t++) {
      const forecast = level + trend;
      fitted.push(forecast);
      const prevLevel = level;
      level = alpha * series[t] + (1 - alpha) * (level + trend);
      trend = beta * (level - prevLevel) + (1 - beta) * trend;
    }
    return { fitted, level, trend, seasonals: [], useSeasonal: false };
  }

  // Additive Holt-Winters initialization
  const firstSeasonMean = series.slice(0, period).reduce((a, b) => a + b, 0) / period;
  const secondSeasonMean = series.slice(period, period * 2).reduce((a, b) => a + b, 0) / period;
  let level = firstSeasonMean;
  let trend = (secondSeasonMean - firstSeasonMean) / period;
  const seasonals = new Array(period).fill(0).map((_, i) => series[i] - firstSeasonMean);

  const fitted: number[] = [];
  for (let t = 0; t < n; t++) {
    const sIdx = t % period;
    const prevS = seasonals[sIdx];
    const forecast = level + trend + prevS;
    fitted.push(forecast);

    const prevLevel = level;
    level = alpha * (series[t] - prevS) + (1 - alpha) * (level + trend);
    trend = beta * (level - prevLevel) + (1 - beta) * trend;
    seasonals[sIdx] = gamma * (series[t] - level) + (1 - gamma) * prevS;
  }

  return { fitted, level, trend, seasonals, useSeasonal: true };
}

function fitHoltWintersModel(
  trainY: number[],
  alpha: number,
  beta: number,
  gamma: number,
  period: number
): InternalModelFit {
  const trainPass = runHoltWintersPass(trainY, alpha, beta, gamma, period);
  const P = Math.max(2, period);

  const predictOut = (state: ReturnType<typeof runHoltWintersPass>, step: number, baseLen: number) => {
    if (!state.useSeasonal) {
      return state.level + step * state.trend;
    }
    const sIdx = (baseLen + step - 1) % P;
    return state.level + step * state.trend + state.seasonals[sIdx];
  };

  return {
    modelName: trainPass.useSeasonal
      ? `Holt-Winters Additive (P=${P})`
      : 'Holt Double Exponential Smoothing',
    shortLabel: trainPass.useSeasonal ? `Holt-Winters` : `Holt Trend`,
    equation: trainPass.useSeasonal
      ? `ŷ(t+h) = L_t + h·b_t + S_{t+h-m}  (α=${alpha.toFixed(2)}, β=${beta.toFixed(2)}, γ=${gamma.toFixed(2)})`
      : `ŷ(t+h) = L_t + h·b_t  (α=${alpha.toFixed(2)}, β=${beta.toFixed(2)})`,
    coefficients: [
      { name: 'α (Level)', value: alpha, description: 'Weight on recent observation level' },
      { name: 'β (Trend)', value: beta, description: 'Smoothing factor for trend slope' },
      { name: 'γ (Seasonal)', value: gamma, description: 'Seasonal index adaptation rate' },
      { name: 'Final Level (L)', value: trainPass.level, description: 'Smoothed level at train end' },
      { name: 'Final Trend (b)', value: trainPass.trend, description: 'Smoothed slope at train end' },
    ],
    paramCount: trainPass.useSeasonal ? 3 + P : 2,
    notes: trainPass.useSeasonal
      ? `Adaptively tracks shifting level, trend, and additive seasonal indices over period ${P}.`
      : `Series training length is shorter than 2×period (${P}); automatically running Double Exponential Trend Smoothing.`,
    predictAtHistory: (t) => {
      if (t < trainPass.fitted.length) return trainPass.fitted[t];
      return predictOut(trainPass, t - trainPass.fitted.length + 1, trainPass.fitted.length);
    },
    predictFuture: (horizon, fullY) => {
      const fullPass = runHoltWintersPass(fullY, alpha, beta, gamma, period);
      return Array.from({ length: horizon }, (_, h) =>
        predictOut(fullPass, h + 1, fullY.length)
      );
    },
  };
}

function fitAutoregressiveModel(trainY: number[], lag: number): InternalModelFit {
  const p = Math.max(1, Math.min(lag, Math.max(1, Math.floor(trainY.length / 3))));
  const X: number[][] = [];
  const yTarget: number[] = [];

  for (let t = p; t < trainY.length; t++) {
    const row = [1];
    for (let k = 1; k <= p; k++) {
      row.push(trainY[t - k]);
    }
    X.push(row);
    yTarget.push(trainY[t]);
  }

  const phi = X.length > p + 1 ? fitOLS(X, yTarget, 1e-4) : [trainY[0] ?? 0, ...new Array(p).fill(0)];

  // Precompute recursive validation forecasts beyond trainY
  const recursivePredict = (seedSeries: number[], steps: number): number[] => {
    const buf = [...seedSeries];
    const out: number[] = [];
    for (let h = 0; h < steps; h++) {
      let pred = phi[0];
      for (let k = 1; k <= p; k++) {
        const idx = buf.length - k;
        pred += phi[k] * (idx >= 0 ? buf[idx] : buf[0]);
      }
      out.push(pred);
      buf.push(pred);
    }
    return out;
  };

  // Cache train one-step fitted + recursive test predictions
  const trainFitted = trainY.map((val, t) => {
    if (t < p) return val;
    let pred = phi[0];
    for (let k = 1; k <= p; k++) pred += phi[k] * trainY[t - k];
    return pred;
  });

  const testCache = recursivePredict(trainY, 200);

  return {
    modelName: `Autoregressive AR(${p})`,
    shortLabel: `AR(${p})`,
    equation: `y_t = ${phi[0].toFixed(2)} + ${phi
      .slice(1)
      .map((w, idx) => `${w.toFixed(3)}·y_{t-${idx + 1}}`)
      .join(' + ')}`,
    coefficients: [
      { name: 'c (Constant)', value: phi[0], description: 'Autoregressive intercept' },
      ...phi.slice(1).map((w, idx) => ({
        name: `φ${idx + 1} (Lag ${idx + 1})`,
        value: w,
        description: `Weight on observation t - ${idx + 1}`,
      })),
    ],
    paramCount: p + 1,
    notes: `Predicts each step as a linear combination of the previous ${p} observations, rolled forward recursively.`,
    predictAtHistory: (t) => {
      if (t < trainFitted.length) return trainFitted[t];
      return testCache[t - trainFitted.length] ?? trainFitted[trainFitted.length - 1];
    },
    predictFuture: (horizon, fullY) => recursivePredict(fullY, horizon),
  };
}

function buildModelFit(trainY: number[], config: ModelConfig, modelId: ModelId): InternalModelFit {
  switch (modelId) {
    case 'linear':
      return fitLinearModel(trainY);
    case 'polynomial':
      return fitPolynomialModel(trainY, config.polyDegree);
    case 'holt_winters':
      return fitHoltWintersModel(
        trainY,
        config.hwAlpha,
        config.hwBeta,
        config.hwGamma,
        config.seasonalPeriod
      );
    case 'seasonal_fourier':
      return fitSeasonalFourierModel(trainY, config.seasonalPeriod);
    case 'autoregressive':
      return fitAutoregressiveModel(trainY, config.arLag);
  }
}

export function runPredictiveModel(
  observations: CleanedObservation[],
  config: ModelConfig
): ModelRunResult {
  const n = observations.length;
  const splitIndex = Math.max(4, Math.min(n - 2, Math.floor(n * config.trainRatio)));
  const allY = observations.map((o) => o.cleanedValue);
  const trainY = allY.slice(0, splitIndex);

  const fit = buildModelFit(trainY, config, config.modelId);
  const z = zCritical(config.confidenceLevel);

  // First pass to measure in-sample/test residual scale for interval estimation
  const rawPreds = observations.map((obs) => fit.predictAtHistory(obs.index));
  const trainResiduals = observations
    .slice(0, splitIndex)
    .map((obs, idx) => obs.cleanedValue - rawPreds[idx]);
  const sigma =
    trainResiduals.length > 2
      ? Math.sqrt(
          trainResiduals.reduce((s, r) => s + r * r, 0) /
            Math.max(1, trainResiduals.length - Math.min(fit.paramCount, trainResiduals.length - 1))
        )
      : 1;

  const fittedSeries: FittedPoint[] = observations.map((obs, idx) => {
    const predicted = rawPreds[idx];
    const residual = obs.cleanedValue - predicted;
    const isTest = idx >= splitIndex;
    const stepDistance = isTest ? idx - splitIndex + 1 : 1;
    const band = z * sigma * (isTest ? Math.sqrt(1 + 0.08 * stepDistance) : 1);
    return {
      index: obs.index,
      timestamp: obs.timestamp,
      actual: obs.cleanedValue,
      predicted: Number(predicted.toFixed(4)),
      residual: Number(residual.toFixed(4)),
      isTest,
      lowerBound: Number((predicted - band).toFixed(4)),
      upperBound: Number((predicted + band).toFixed(4)),
    };
  });

  const metrics = computeMetrics(fittedSeries, fit.paramCount);
  const residualBins = computeResidualHistogram(fittedSeries.map((f) => f.residual));

  // Project future horizon using full historical cleaned series for Holt-Winters / AR state continuity,
  // or full-series OLS fit if desired? Wait: for regression models (linear/poly/fourier), let's refit on ALL cleaned observations
  // so future forecasts incorporate the newest data up to T_end, while keeping train/test split strictly honest for evaluation metrics!
  const fullFit = buildModelFit(allY, config, config.modelId);
  const futureValues = fullFit.predictFuture(config.horizon, allY);
  const lastTs = observations[observations.length - 1]?.timestamp ?? '0';
  const futureTimestamps = extrapolateTimestamps(lastTs, config.horizon);

  const evalScale = Math.max(metrics.testRmse, sigma, 1e-4);

  const futureForecast: ForecastPoint[] = futureValues.map((val, idx) => {
    const step = idx + 1;
    // Prediction interval widens with square root of forecast horizon
    const margin = z * evalScale * Math.sqrt(1 + step * 0.14);
    return {
      step,
      index: n + idx,
      timestamp: futureTimestamps[idx],
      predicted: Number(val.toFixed(4)),
      lower: Number((val - margin).toFixed(4)),
      upper: Number((val + margin).toFixed(4)),
    };
  });

  return {
    modelId: config.modelId,
    modelName: fit.modelName,
    shortLabel: fit.shortLabel,
    equation: fit.equation,
    coefficients: fit.coefficients,
    splitIndex,
    fittedSeries,
    futureForecast,
    metrics,
    residualBins,
    notes: fit.notes,
  };
}

export function benchmarkAllModels(
  observations: CleanedObservation[],
  config: ModelConfig
): ModelBenchmarkRow[] {
  const modelIds: ModelId[] = [
    'linear',
    'polynomial',
    'holt_winters',
    'seasonal_fourier',
    'autoregressive',
  ];

  const rows = modelIds.map((id) => {
    const res = runPredictiveModel(observations, { ...config, modelId: id });
    return {
      modelId: id,
      modelName: res.modelName,
      testRmse: res.metrics.testRmse,
      testMae: res.metrics.testMae,
      testMape: res.metrics.testMape,
      testR2: res.metrics.testR2,
      trainRmse: res.metrics.trainRmse,
      aic: res.metrics.aic,
      isBest: false,
    };
  });

  rows.sort((a, b) => a.testRmse - b.testRmse);
  if (rows.length > 0) rows[0].isBest = true;
  return rows;
}
