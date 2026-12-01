export type DatasetFrequency = 'monthly' | 'daily' | 'quarterly' | 'hourly' | 'custom';

export interface RawObservation {
  timestamp: string;
  value: number | null;
}

export interface DatasetPreset {
  id: string;
  name: string;
  unit: string;
  frequency: DatasetFrequency;
  defaultPeriod: number;
  description: string;
  sourceContext: string;
  observations: RawObservation[];
}

export type ImputationStrategy = 'linear' | 'ffill' | 'rolling_mean' | 'drop';
export type OutlierMethod = 'zscore' | 'iqr';
export type OutlierAction = 'clip' | 'rolling_median' | 'flag';

export interface PreprocessingConfig {
  deduplicate: boolean;
  imputation: ImputationStrategy;
  outlierMethod: OutlierMethod;
  outlierThreshold: number; // 0 means disabled
  outlierAction: OutlierAction;
  smoothingWindow: 1 | 3 | 5 | 7;
}

export type CleaningStatus =
  | 'original'
  | 'imputed'
  | 'outlier_clipped'
  | 'outlier_flagged'
  | 'smoothed'
  | 'deduplicated';

export interface CleanedObservation {
  index: number;
  timestamp: string;
  rawValue: number | null;
  cleanedValue: number;
  status: CleaningStatus;
  zScore: number;
  isOutlier: boolean;
  wasMissing: boolean;
}

export interface DataQualityAudit {
  rawCount: number;
  cleanedCount: number;
  missingCount: number;
  imputedCount: number;
  droppedCount: number;
  duplicateCount: number;
  outlierCount: number;
  mean: number;
  stdDev: number;
  min: number;
  max: number;
  median: number;
  skewness: number;
}

export interface PreprocessingResult {
  observations: CleanedObservation[];
  audit: DataQualityAudit;
}

export type ModelId =
  | 'linear'
  | 'polynomial'
  | 'holt_winters'
  | 'seasonal_fourier'
  | 'autoregressive';

export interface ModelConfig {
  modelId: ModelId;
  polyDegree: 2 | 3 | 4;
  hwAlpha: number;
  hwBeta: number;
  hwGamma: number;
  seasonalPeriod: number;
  arLag: number;
  trainRatio: number;
  horizon: number;
  confidenceLevel: 0.8 | 0.9 | 0.95;
}

export interface ModelCoefficient {
  name: string;
  value: number;
  description: string;
}

export interface FittedPoint {
  index: number;
  timestamp: string;
  actual: number;
  predicted: number;
  residual: number;
  isTest: boolean;
  lowerBound: number;
  upperBound: number;
}

export interface ForecastPoint {
  step: number;
  index: number;
  timestamp: string;
  predicted: number;
  lower: number;
  upper: number;
}

export interface EvaluationMetrics {
  trainRmse: number;
  testRmse: number;
  testMae: number;
  testMape: number;
  trainR2: number;
  testR2: number;
  aic: number;
  durbinWatson: number;
  residualMean: number;
  residualStd: number;
  residualSkewness: number;
}

export interface HistogramBin {
  label: string;
  min: number;
  max: number;
  count: number;
  normalExpected: number;
}

export interface ModelRunResult {
  modelId: ModelId;
  modelName: string;
  shortLabel: string;
  equation: string;
  coefficients: ModelCoefficient[];
  splitIndex: number;
  fittedSeries: FittedPoint[];
  futureForecast: ForecastPoint[];
  metrics: EvaluationMetrics;
  residualBins: HistogramBin[];
  notes: string;
}

export interface ModelBenchmarkRow {
  modelId: ModelId;
  modelName: string;
  testRmse: number;
  testMae: number;
  testMape: number;
  testR2: number;
  trainRmse: number;
  aic: number;
  isBest: boolean;
}
