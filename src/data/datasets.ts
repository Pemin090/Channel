import { DatasetPreset, RawObservation } from '../types/analytics';

function generateMonthlyTimestamps(startYear: number, startMonth: number, count: number): string[] {
  const result: string[] = [];
  for (let i = 0; i < count; i++) {
    const totalMonths = startYear * 12 + (startMonth - 1) + i;
    const year = Math.floor(totalMonths / 12);
    const month = (totalMonths % 12) + 1;
    result.push(`${year}-${String(month).padStart(2, '0')}`);
  }
  return result;
}

function generateDailyTimestamps(startDateStr: string, count: number): string[] {
  const result: string[] = [];
  const start = new Date(`${startDateStr}T00:00:00Z`);
  for (let i = 0; i < count; i++) {
    const d = new Date(start.getTime() + i * 86400000);
    result.push(d.toISOString().slice(0, 10));
  }
  return result;
}

// Deterministic pseudo-random helper so datasets stay consistent across reloads
function seededNoise(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}

function buildRetailRevenue(): RawObservation[] {
  const timestamps = generateMonthlyTimestamps(2019, 1, 94);
  const obs: RawObservation[] = timestamps.map((ts, i) => {
    const monthIdx = i % 12;
    const seasonal =
      monthIdx === 10 ? 34 : // Nov Black Friday
      monthIdx === 11 ? 58 : // Dec holiday surge
      monthIdx === 0 ? -18 : // Jan pullback
      monthIdx === 1 ? -14 : // Feb trough
      Math.sin((2 * Math.PI * monthIdx) / 12 - 1.1) * 14;
    const trend = 142 + i * 1.48 + 0.004 * i * i;
    const noise = seededNoise(i + 101) * 5.8;
    const val = Number((trend + seasonal + noise).toFixed(2));
    return { timestamp: ts, value: val };
  });

  // Inject realistic data quality defects for preprocessing demonstration
  obs[14].value = null; // 2020-03 missing
  obs[15].value = null; // 2020-04 missing
  obs[39].value = 412.5; // Promotional outlier spike
  obs[62].value = null; // 2024-03 missing
  obs[76].value = 84.2; // Reporting drop outlier
  // Inject a duplicate timestamp near index 50
  obs.splice(51, 0, { timestamp: obs[50].timestamp, value: Number(((obs[50].value ?? 220) + 12.4).toFixed(2)) });
  return obs;
}

function buildGridDemand(): RawObservation[] {
  const timestamps = generateDailyTimestamps('2026-06-01', 120);
  const obs: RawObservation[] = timestamps.map((ts, i) => {
    const dayOfWeek = i % 7;
    const weeklyEffect = dayOfWeek === 5 || dayOfWeek === 6 ? -145 : 58; // Weekend dip
    const summerWave = Math.sin((2 * Math.PI * i) / 90 + 0.4) * 185; // Seasonal temperature arc
    const base = 1840 - i * 1.1;
    const noise = seededNoise(i + 307) * 38;
    return {
      timestamp: ts,
      value: Number((base + weeklyEffect + summerWave + noise).toFixed(1)),
    };
  });

  obs[18].value = null;
  obs[43].value = 2690.4; // Heatwave grid spike outlier
  obs[44].value = null;
  obs[45].value = null;
  obs[89].value = 1120.0; // Substation telemetry drop outlier
  obs[102].value = null;
  return obs;
}

function buildSaasMrr(): RawObservation[] {
  const timestamps = generateMonthlyTimestamps(2020, 11, 72);
  const obs: RawObservation[] = timestamps.map((ts, i) => {
    const growth = 48 + 1.35 * i + 0.042 * i * i;
    const quarterEndBump = (i % 3 === 2 ? 7.5 : -2.2);
    const noise = seededNoise(i + 509) * 4.5;
    return {
      timestamp: ts,
      value: Number((growth + quarterEndBump + noise).toFixed(2)),
    };
  });

  obs[21].value = null;
  obs[35].value = 289.4; // Enterprise annual lump-sum anomaly
  obs[53].value = null;
  obs.splice(42, 0, { timestamp: obs[41].timestamp, value: Number(((obs[41].value ?? 180) - 6.8).toFixed(2)) });
  return obs;
}

function buildCo2Trend(): RawObservation[] {
  const timestamps = generateMonthlyTimestamps(2018, 12, 96);
  const obs: RawObservation[] = timestamps.map((ts, i) => {
    const month = i % 12;
    const secular = 409.5 + 0.212 * i;
    const seasonal = 3.25 * Math.sin((2 * Math.PI * (month + 1)) / 12) + 0.85 * Math.cos((4 * Math.PI * (month + 1)) / 12);
    const noise = seededNoise(i + 733) * 0.38;
    return {
      timestamp: ts,
      value: Number((secular + seasonal + noise).toFixed(2)),
    };
  });

  obs[27].value = null;
  obs[58].value = 439.8; // Sensor calibration spike
  obs[71].value = null;
  return obs;
}

export const DATASET_PRESETS: DatasetPreset[] = [
  {
    id: 'retail_revenue',
    name: 'Omni-Channel Retail Sales',
    unit: '$K USD',
    frequency: 'monthly',
    defaultPeriod: 12,
    description: 'Monthly net merchandise revenue exhibiting steady multi-year growth, strong Q4 holiday seasonality, 3 reporting gaps, 2 outlier anomalies, and 1 duplicate entry.',
    sourceContext: 'Monthly POS & E-Commerce Ledger (2019–2026)',
    observations: buildRetailRevenue(),
  },
  {
    id: 'grid_demand',
    name: 'Regional Power Grid Load',
    unit: 'MW',
    frequency: 'daily',
    defaultPeriod: 7,
    description: 'Daily peak megawatt load with weekday/weekend 7-day cyclicity, summer cooling wave, 4 telemetry dropouts, and 2 grid anomaly spikes.',
    sourceContext: 'Regional Transmission SCADA Feed (120 Days)',
    observations: buildGridDemand(),
  },
  {
    id: 'saas_mrr',
    name: 'Enterprise SaaS MRR',
    unit: '$K USD',
    frequency: 'monthly',
    defaultPeriod: 3,
    description: 'Monthly recurring subscription revenue showing accelerating quadratic expansion, quarter-end close bumps, 2 missing periods, and a billing lump-sum spike.',
    sourceContext: 'Subscription Billing Cohort (2020–2026)',
    observations: buildSaasMrr(),
  },
  {
    id: 'co2_trend',
    name: 'Atmospheric CO2 Baseline',
    unit: 'ppm',
    frequency: 'monthly',
    defaultPeriod: 12,
    description: 'Monthly atmospheric carbon dioxide concentration featuring linear secular drift paired with clean boreal biosphere sinusoidal cycles and sensor gaps.',
    sourceContext: 'High-Altitude Observatory Series (2018–2026)',
    observations: buildCo2Trend(),
  },
];

export interface ParsedCSVPreview {
  headers: string[];
  rows: string[][];
  suggestedDateCol: number;
  suggestedValueCol: number;
}

export function parseRawCSVText(csvText: string): ParsedCSVPreview {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    throw new Error('CSV must contain a header row and at least 2 data rows.');
  }

  const splitLine = (line: string): string[] => {
    const cells: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === ',' && !inQuotes) {
        cells.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    return cells;
  };

  const headers = splitLine(lines[0]);
  const rows = lines.slice(1).map(splitLine);

  // Heuristic column detection
  let suggestedDateCol = 0;
  let suggestedValueCol = Math.min(1, headers.length - 1);

  headers.forEach((h, idx) => {
    const lower = h.toLowerCase();
    if (lower.includes('date') || lower.includes('time') || lower.includes('month') || lower.includes('period') || lower.includes('year')) {
      suggestedDateCol = idx;
    }
  });

  for (let idx = 0; idx < headers.length; idx++) {
    if (idx === suggestedDateCol) continue;
    const numericRatio =
      rows.slice(0, 15).filter((r) => r[idx] !== undefined && r[idx] !== '' && !Number.isNaN(Number(r[idx]))).length /
      Math.min(15, rows.length);
    if (numericRatio >= 0.5) {
      suggestedValueCol = idx;
      break;
    }
  }

  return {
    headers,
    rows,
    suggestedDateCol,
    suggestedValueCol,
  };
}

export function buildObservationsFromCSV(
  preview: ParsedCSVPreview,
  dateCol: number,
  valueCol: number
): RawObservation[] {
  return preview.rows
    .map((row, idx) => {
      const rawTs = (row[dateCol] ?? '').trim() || `Row-${idx + 1}`;
      const rawValStr = (row[valueCol] ?? '').trim();
      const parsed = rawValStr === '' || rawValStr.toLowerCase() === 'null' || rawValStr.toLowerCase() === 'na' || rawValStr.toLowerCase() === 'nan'
        ? null
        : Number(rawValStr.replace(/[$,]/g, ''));

      return {
        timestamp: rawTs,
        value: parsed !== null && Number.isFinite(parsed) ? parsed : null,
      };
    })
    .filter((obs) => obs.timestamp.length > 0);
}
