import React, { useMemo, useState } from 'react';
import { Download, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { DATASET_PRESETS } from './data/datasets';
import { preprocessDataset } from './engine/preprocessing';
import { benchmarkAllModels, runPredictiveModel } from './engine/models';
import {
  DatasetPreset,
  ImputationStrategy,
  ModelConfig,
  ModelId,
  OutlierAction,
  OutlierMethod,
  PreprocessingConfig,
  RawObservation,
} from './types/analytics';
import { ForecastChart } from './components/ForecastChart';
import { DatasetCleaningView } from './components/DatasetCleaningView';
import { ResidualsDiagnosticsView } from './components/ResidualsDiagnosticsView';
import { MethodologyGuideView } from './components/MethodologyGuideView';

type ActiveTab = 'forecast' | 'cleaning' | 'diagnostics' | 'methodology';

const DEFAULT_PREPROCESSING: PreprocessingConfig = {
  deduplicate: true,
  imputation: 'linear',
  outlierMethod: 'zscore',
  outlierThreshold: 2.5,
  outlierAction: 'clip',
  smoothingWindow: 1,
};

const DEFAULT_MODEL_CONFIG: ModelConfig = {
  modelId: 'seasonal_fourier',
  polyDegree: 2,
  hwAlpha: 0.35,
  hwBeta: 0.12,
  hwGamma: 0.3,
  seasonalPeriod: 12,
  arLag: 3,
  trainRatio: 0.8,
  horizon: 12,
  confidenceLevel: 0.95,
};

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('forecast');
  const [sidebarOpenMobile, setSidebarOpenMobile] = useState(false);

  const [presets, setPresets] = useState<DatasetPreset[]>(DATASET_PRESETS);
  const [selectedDatasetId, setSelectedDatasetId] = useState<string>(DATASET_PRESETS[0].id);

  const [prepConfig, setPrepConfig] = useState<PreprocessingConfig>(DEFAULT_PREPROCESSING);
  const [modelConfig, setModelConfig] = useState<ModelConfig>(DEFAULT_MODEL_CONFIG);

  const activeDataset = useMemo(
    () => presets.find((d) => d.id === selectedDatasetId) ?? presets[0],
    [presets, selectedDatasetId]
  );

  const handleDatasetChange = (id: string) => {
    setSelectedDatasetId(id);
    const ds = presets.find((p) => p.id === id);
    if (ds) {
      setModelConfig((prev) => ({
        ...prev,
        seasonalPeriod: ds.defaultPeriod,
      }));
    }
  };

  const handleImportCustomDataset = (
    name: string,
    unit: string,
    observations: RawObservation[]
  ) => {
    const customId = `custom_${Date.now()}`;
    const newPreset: DatasetPreset = {
      id: customId,
      name,
      unit,
      frequency: 'custom',
      defaultPeriod: Math.min(12, Math.max(2, Math.floor(observations.length / 4))),
      description: `User-uploaded historical dataset (${observations.length} raw records).`,
      sourceContext: 'Imported CSV File',
      observations,
    };
    setPresets((prev) => [newPreset, ...prev]);
    setSelectedDatasetId(customId);
    setModelConfig((prev) => ({
      ...prev,
      seasonalPeriod: newPreset.defaultPeriod,
    }));
  };

  const resetAllSettings = () => {
    setPrepConfig(DEFAULT_PREPROCESSING);
    setModelConfig({
      ...DEFAULT_MODEL_CONFIG,
      seasonalPeriod: activeDataset.defaultPeriod,
    });
  };

  const preprocessingResult = useMemo(
    () => preprocessDataset(activeDataset.observations, prepConfig),
    [activeDataset, prepConfig]
  );

  const modelResult = useMemo(
    () => runPredictiveModel(preprocessingResult.observations, modelConfig),
    [preprocessingResult.observations, modelConfig]
  );

  const benchmarkRows = useMemo(
    () => benchmarkAllModels(preprocessingResult.observations, modelConfig),
    [preprocessingResult.observations, modelConfig]
  );

  const handleExportCSV = () => {
    const header = [
      'Timestamp',
      'Segment',
      'Raw_Value',
      'Cleaned_Value',
      'Predicted_Value',
      'Residual',
      'Lower_Bound',
      'Upper_Bound',
      'Cleaning_Status',
    ].join(',');

    const historyRows = modelResult.fittedSeries.map((pt, idx) => {
      const obs = preprocessingResult.observations[idx];
      return [
        `"${pt.timestamp}"`,
        pt.isTest ? 'Validation' : 'Train',
        obs?.rawValue !== null && obs?.rawValue !== undefined ? obs.rawValue : '',
        pt.actual,
        pt.predicted,
        pt.residual,
        pt.lowerBound,
        pt.upperBound,
        obs?.status ?? 'original',
      ].join(',');
    });

    const forecastRows = modelResult.futureForecast.map((f) =>
      [
        `"${f.timestamp}"`,
        'Forecast',
        '',
        '',
        f.predicted,
        '',
        f.lower,
        f.upper,
        'projected',
      ].join(',')
    );

    const csvContent = [header, ...historyRows, ...forecastRows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${activeDataset.id}_${modelConfig.modelId}_forecast.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const lastObserved =
    preprocessingResult.observations[preprocessingResult.observations.length - 1]?.cleanedValue ?? 0;
  const finalProjected =
    modelResult.futureForecast[modelResult.futureForecast.length - 1]?.predicted ?? lastObserved;
  const projectedDeltaPct =
    Math.abs(lastObserved) > 1e-6
      ? ((finalProjected - lastObserved) / Math.abs(lastObserved)) * 100
      : 0;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Top Bar — 3-Zone Contract */}
      <header className="bg-white border-b border-slate-200 px-6 h-14 flex items-center justify-between gap-8 sticky top-0 z-30">
        {/* Zone 1: Brand Wordmark */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('forecast');
          }}
          className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          Meridian Forecast
        </a>

        {/* Zone 2: Single-line Navigation Tabs */}
        <nav className="hidden md:flex items-center gap-7 text-sm font-medium">
          {(
            [
              { id: 'forecast', label: 'Model & Forecast' },
              { id: 'cleaning', label: 'Dataset & Cleaning' },
              { id: 'diagnostics', label: 'Accuracy & Residuals' },
              { id: 'methodology', label: 'Methodology' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`h-14 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === item.id
                  ? 'border-blue-600 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setSidebarOpenMobile((v) => !v)}
            className="lg:hidden inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Controls</span>
          </button>
          <button
            type="button"
            onClick={handleExportCSV}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </header>

      {/* Mobile Tab Bar */}
      <div className="md:hidden bg-white border-b border-slate-200 px-4 py-2 flex items-center gap-2 overflow-x-auto">
        {(
          [
            { id: 'forecast', label: 'Model & Forecast' },
            { id: 'cleaning', label: 'Dataset & Cleaning' },
            { id: 'diagnostics', label: 'Accuracy & Residuals' },
            { id: 'methodology', label: 'Methodology' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setActiveTab(item.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
              activeTab === item.id
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Main Workspace: Sidebar + Content Viewport */}
      <div className="flex-1 flex flex-col lg:flex-row">
        {/* Left Configuration Rail */}
        <aside
          className={`${
            sidebarOpenMobile ? 'block' : 'hidden'
          } lg:block w-full lg:w-[296px] shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 p-5 space-y-6`}
        >
          {/* Section 1: Historical Dataset */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold text-slate-900">1. Historical Dataset</h2>
              <button
                type="button"
                onClick={resetAllSettings}
                className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-900 cursor-pointer"
                title="Reset parameters to defaults"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>
            </div>
            <select
              aria-label="Select historical dataset"
              value={activeDataset.id}
              onChange={(e) => handleDatasetChange(e.target.value)}
              className="w-full px-3 py-2 text-xs font-medium text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {presets.map((ds) => (
                <option key={ds.id} value={ds.id}>
                  {ds.name} ({ds.observations.length} pts)
                </option>
              ))}
            </select>
            <p className="text-xs text-slate-500 leading-relaxed">
              {activeDataset.description}
            </p>
          </section>

          <hr className="border-slate-200" />

          {/* Section 2: Data Cleaning & Preprocessing */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold text-slate-900">2. Cleaning &amp; Preprocessing</h2>
              <button
                type="button"
                onClick={() => setActiveTab('cleaning')}
                className="text-[11px] font-medium text-blue-600 hover:underline cursor-pointer"
              >
                Inspect Rows
              </button>
            </div>

            <div>
              <label className="block text-xs text-slate-600 mb-1">Missing Value Imputation</label>
              <select
                value={prepConfig.imputation}
                onChange={(e) =>
                  setPrepConfig((p) => ({
                    ...p,
                    imputation: e.target.value as ImputationStrategy,
                  }))
                }
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="linear">Linear Interpolation</option>
                <option value="rolling_mean">Local Rolling Mean (±3)</option>
                <option value="ffill">Forward Fill (LOCF)</option>
                <option value="drop">Drop Missing Rows</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs text-slate-600 mb-1">Outlier Method</label>
                <select
                  value={prepConfig.outlierMethod}
                  onChange={(e) =>
                    setPrepConfig((p) => ({
                      ...p,
                      outlierMethod: e.target.value as OutlierMethod,
                      outlierThreshold: e.target.value === 'iqr' ? 1.5 : 2.5,
                    }))
                  }
                  className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                >
                  <option value="zscore">Modified Z-Score</option>
                  <option value="iqr">IQR Fence</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Outlier Action</label>
                <select
                  value={prepConfig.outlierAction}
                  onChange={(e) =>
                    setPrepConfig((p) => ({
                      ...p,
                      outlierAction: e.target.value as OutlierAction,
                    }))
                  }
                  className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                >
                  <option value="clip">Clip to Bound</option>
                  <option value="rolling_median">Rolling Median</option>
                  <option value="flag">Flag Only</option>
                </select>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="text-slate-600">
                  {prepConfig.outlierMethod === 'zscore' ? 'Sigma Threshold' : 'IQR Multiplier'}
                </span>
                <span className="font-mono tabular-nums text-slate-900 font-medium">
                  {prepConfig.outlierThreshold === 0
                    ? 'Off'
                    : `${prepConfig.outlierThreshold.toFixed(1)}${prepConfig.outlierMethod === 'zscore' ? 'σ' : '×'}`}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={4}
                step={0.5}
                value={prepConfig.outlierThreshold}
                onChange={(e) =>
                  setPrepConfig((p) => ({ ...p, outlierThreshold: Number(e.target.value) }))
                }
                className="w-full accent-blue-600 cursor-pointer"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-600 mb-1">Moving Average Smoothing</label>
              <div className="grid grid-cols-4 gap-1 p-1 bg-slate-100 rounded-md">
                {([1, 3, 5, 7] as const).map((win) => (
                  <button
                    key={win}
                    type="button"
                    onClick={() => setPrepConfig((p) => ({ ...p, smoothingWindow: win }))}
                    className={`py-1 text-xs font-mono tabular-nums rounded transition-colors cursor-pointer ${
                      prepConfig.smoothingWindow === win
                        ? 'bg-white text-slate-900 font-medium shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {win === 1 ? 'None' : `${win}p`}
                  </button>
                ))}
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={prepConfig.deduplicate}
                onChange={(e) =>
                  setPrepConfig((p) => ({ ...p, deduplicate: e.target.checked }))
                }
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span>Merge duplicate timestamps (mean)</span>
            </label>

            <div className="text-xs text-slate-500 pt-1 font-mono tabular-nums">
              {preprocessingResult.audit.cleanedCount} clean rows ·{' '}
              {preprocessingResult.audit.imputedCount} imputed ·{' '}
              {preprocessingResult.audit.outlierCount} outliers
            </div>
          </section>

          <hr className="border-slate-200" />

          {/* Section 3: Predictive Model & Horizon */}
          <section className="space-y-3">
            <h2 className="text-xs font-semibold text-slate-900">3. Predictive Model</h2>

            <div>
              <label className="block text-xs text-slate-600 mb-1">Model Architecture</label>
              <select
                value={modelConfig.modelId}
                onChange={(e) =>
                  setModelConfig((m) => ({ ...m, modelId: e.target.value as ModelId }))
                }
                className="w-full px-2.5 py-2 text-xs font-medium bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="linear">Linear Regression (OLS)</option>
                <option value="polynomial">Polynomial Regression</option>
                <option value="seasonal_fourier">Seasonal Harmonic Regression</option>
                <option value="holt_winters">Holt-Winters Exponential Smoothing</option>
                <option value="autoregressive">Autoregressive AR(p)</option>
              </select>
            </div>

            {/* Model-Specific Hyperparameters */}
            {modelConfig.modelId === 'polynomial' && (
              <div>
                <label className="block text-xs text-slate-600 mb-1">Polynomial Degree</label>
                <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-md">
                  {([2, 3, 4] as const).map((deg) => (
                    <button
                      key={deg}
                      type="button"
                      onClick={() => setModelConfig((m) => ({ ...m, polyDegree: deg }))}
                      className={`py-1 text-xs font-mono rounded transition-colors cursor-pointer ${
                        modelConfig.polyDegree === deg
                          ? 'bg-white text-slate-900 font-medium shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Deg {deg}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {(modelConfig.modelId === 'seasonal_fourier' ||
              modelConfig.modelId === 'holt_winters') && (
              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="text-slate-600">Seasonal Period (P)</span>
                  <span className="font-mono tabular-nums font-medium text-slate-900">
                    {modelConfig.seasonalPeriod} periods
                  </span>
                </div>
                <input
                  type="range"
                  min={2}
                  max={24}
                  step={1}
                  value={modelConfig.seasonalPeriod}
                  onChange={(e) =>
                    setModelConfig((m) => ({ ...m, seasonalPeriod: Number(e.target.value) }))
                  }
                  className="w-full accent-blue-600 cursor-pointer"
                />
              </div>
            )}

            {modelConfig.modelId === 'holt_winters' && (
              <div className="space-y-2 pt-1">
                <div>
                  <div className="flex justify-between text-[11px] text-slate-600">
                    <span>Level Smoothing (α)</span>
                    <span className="font-mono tabular-nums">{modelConfig.hwAlpha.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={0.05}
                    max={0.95}
                    step={0.05}
                    value={modelConfig.hwAlpha}
                    onChange={(e) =>
                      setModelConfig((m) => ({ ...m, hwAlpha: Number(e.target.value) }))
                    }
                    className="w-full accent-blue-600 cursor-pointer"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[11px] text-slate-600">
                    <span>Trend Smoothing (β)</span>
                    <span className="font-mono tabular-nums">{modelConfig.hwBeta.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={0.02}
                    max={0.6}
                    step={0.02}
                    value={modelConfig.hwBeta}
                    onChange={(e) =>
                      setModelConfig((m) => ({ ...m, hwBeta: Number(e.target.value) }))
                    }
                    className="w-full accent-blue-600 cursor-pointer"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[11px] text-slate-600">
                    <span>Seasonal Smoothing (γ)</span>
                    <span className="font-mono tabular-nums">{modelConfig.hwGamma.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={0.05}
                    max={0.85}
                    step={0.05}
                    value={modelConfig.hwGamma}
                    onChange={(e) =>
                      setModelConfig((m) => ({ ...m, hwGamma: Number(e.target.value) }))
                    }
                    className="w-full accent-blue-600 cursor-pointer"
                  />
                </div>
              </div>
            )}

            {modelConfig.modelId === 'autoregressive' && (
              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="text-slate-600">Autoregressive Lags (p)</span>
                  <span className="font-mono tabular-nums font-medium text-slate-900">
                    {modelConfig.arLag} lags
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={8}
                  step={1}
                  value={modelConfig.arLag}
                  onChange={(e) =>
                    setModelConfig((m) => ({ ...m, arLag: Number(e.target.value) }))
                  }
                  className="w-full accent-blue-600 cursor-pointer"
                />
              </div>
            )}

            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="text-slate-600">Train / Validation Split</span>
                <span className="font-mono tabular-nums font-medium text-slate-900">
                  {Math.round(modelConfig.trainRatio * 100)}% / {100 - Math.round(modelConfig.trainRatio * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.6}
                max={0.95}
                step={0.05}
                value={modelConfig.trainRatio}
                onChange={(e) =>
                  setModelConfig((m) => ({ ...m, trainRatio: Number(e.target.value) }))
                }
                className="w-full accent-blue-600 cursor-pointer"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="text-slate-600">Forecast Horizon</span>
                <span className="font-mono tabular-nums font-medium text-slate-900">
                  {modelConfig.horizon} periods
                </span>
              </div>
              <input
                type="range"
                min={3}
                max={36}
                step={1}
                value={modelConfig.horizon}
                onChange={(e) =>
                  setModelConfig((m) => ({ ...m, horizon: Number(e.target.value) }))
                }
                className="w-full accent-blue-600 cursor-pointer"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-600 mb-1">Confidence Interval</label>
              <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-md">
                {([0.8, 0.9, 0.95] as const).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setModelConfig((m) => ({ ...m, confidenceLevel: lvl }))}
                    className={`py-1 text-xs font-mono tabular-nums rounded transition-colors cursor-pointer ${
                      modelConfig.confidenceLevel === lvl
                        ? 'bg-white text-slate-900 font-medium shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {Math.round(lvl * 100)}%
                  </button>
                ))}
              </div>
            </div>
          </section>
        </aside>

        {/* Main Analytical Content */}
        <main className="flex-1 min-w-0 p-6 space-y-6">
          {/* Context Title & Source Line */}
          <div className="flex flex-wrap items-baseline justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                {activeDataset.name}
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                {activeDataset.sourceContext} <span aria-hidden="true">·</span> Unit: {activeDataset.unit} <span aria-hidden="true">·</span> Active Model: {modelResult.modelName}
              </p>
            </div>
          </div>

          {/* 4-Column KPI Strip (Flat Single-Elevation Surface with Hairline Dividers) */}
          <div className="bg-white border border-slate-200 rounded-lg grid grid-cols-2 xl:grid-cols-4 divide-y xl:divide-y-0 xl:divide-x divide-slate-200">
            <div className="p-4">
              <div className="text-xs text-slate-500">Holdout Test RMSE</div>
              <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
                {modelResult.metrics.testRmse.toFixed(2)}{' '}
                <span className="text-xs font-normal text-slate-500">{activeDataset.unit}</span>
              </div>
              <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                Train RMSE: {modelResult.metrics.trainRmse.toFixed(2)}
              </div>
            </div>

            <div className="p-4">
              <div className="text-xs text-slate-500">Holdout Test MAE / MAPE</div>
              <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
                {modelResult.metrics.testMape.toFixed(2)}%
              </div>
              <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                MAE: {modelResult.metrics.testMae.toFixed(2)} {activeDataset.unit}
              </div>
            </div>

            <div className="p-4">
              <div className="text-xs text-slate-500">Validation R² Fit</div>
              <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
                {modelResult.metrics.testR2.toFixed(3)}
              </div>
              <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                Train R²: {modelResult.metrics.trainR2.toFixed(3)}
              </div>
            </div>

            <div className="p-4">
              <div className="text-xs text-slate-500">
                Horizon End ({modelResult.futureForecast[modelResult.futureForecast.length - 1]?.timestamp})
              </div>
              <div className="text-2xl font-semibold font-mono tabular-nums text-blue-700 mt-1">
                {finalProjected.toFixed(2)}{' '}
                <span className="text-xs font-normal text-slate-500">{activeDataset.unit}</span>
              </div>
              <div className="text-xs text-slate-600 mt-1 font-mono tabular-nums">
                {projectedDeltaPct >= 0 ? '+' : ''}
                {projectedDeltaPct.toFixed(1)}% vs latest ({lastObserved.toFixed(1)})
              </div>
            </div>
          </div>

          {/* Primary Tab Views */}
          {activeTab === 'forecast' && (
            <div className="space-y-6">
              <ForecastChart
                cleanedObservations={preprocessingResult.observations}
                modelResult={modelResult}
                unit={activeDataset.unit}
                confidenceLevel={modelConfig.confidenceLevel}
              />

              {/* Two-column Bottom Detail: Model Benchmark Comparison + Forecast Schedule */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                {/* Model Accuracy Benchmark Table */}
                <div className="xl:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
                    <div>
                      <h2 className="text-sm font-semibold text-slate-900">
                        Multi-Model Holdout Accuracy Benchmark
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        All 5 models evaluated on the same chronological validation window; click any row to activate
                      </p>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-2.5 px-4 font-medium">Model Family</th>
                          <th className="py-2.5 px-3 font-medium text-right">Test RMSE</th>
                          <th className="py-2.5 px-3 font-medium text-right">Test MAPE</th>
                          <th className="py-2.5 px-3 font-medium text-right">Test R²</th>
                          <th className="py-2.5 px-4 font-medium text-right">AIC</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {benchmarkRows.map((row) => {
                          const isSelected = row.modelId === modelConfig.modelId;
                          return (
                            <tr
                              key={row.modelId}
                              onClick={() =>
                                setModelConfig((m) => ({ ...m, modelId: row.modelId }))
                              }
                              className={`cursor-pointer transition-colors ${
                                isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                              }`}
                            >
                              <td className="py-2.5 px-4">
                                <div className="font-medium text-slate-900 flex items-center gap-2">
                                  <span>{row.modelName}</span>
                                  {row.isBest && (
                                    <span className="text-[11px] font-medium text-emerald-700">
                                      Lowest Error
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 font-mono tabular-nums text-right font-medium text-slate-900">
                                {row.testRmse.toFixed(2)}
                              </td>
                              <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700">
                                {row.testMape.toFixed(2)}%
                              </td>
                              <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700">
                                {row.testR2.toFixed(3)}
                              </td>
                              <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-500">
                                {row.aic.toFixed(1)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Future Forecast Values Table */}
                <div className="xl:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200">
                    <h2 className="text-sm font-semibold text-slate-900">
                      Projected Horizon Schedule ({modelResult.futureForecast.length} periods)
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Point estimates with {Math.round(modelConfig.confidenceLevel * 100)}% prediction intervals ({activeDataset.unit})
                    </p>
                  </div>
                  <div className="overflow-x-auto max-h-72 overflow-y-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-slate-50 sticky top-0 border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-2 px-4 font-medium">Period</th>
                          <th className="py-2 px-3 font-medium text-right">Lower</th>
                          <th className="py-2 px-3 font-medium text-right">Forecast</th>
                          <th className="py-2 px-4 font-medium text-right">Upper</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {modelResult.futureForecast.map((f) => (
                          <tr key={f.step} className="hover:bg-slate-50">
                            <td className="py-2 px-4 font-mono tabular-nums text-slate-900">
                              {f.timestamp}
                            </td>
                            <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-500">
                              {f.lower.toFixed(2)}
                            </td>
                            <td className="py-2 px-3 font-mono tabular-nums text-right font-semibold text-blue-700">
                              {f.predicted.toFixed(2)}
                            </td>
                            <td className="py-2 px-4 font-mono tabular-nums text-right text-slate-500">
                              {f.upper.toFixed(2)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'cleaning' && (
            <DatasetCleaningView
              datasetName={activeDataset.name}
              unit={activeDataset.unit}
              cleanedObservations={preprocessingResult.observations}
              audit={preprocessingResult.audit}
              onImportCustomDataset={handleImportCustomDataset}
            />
          )}

          {activeTab === 'diagnostics' && (
            <ResidualsDiagnosticsView
              modelResult={modelResult}
              unit={activeDataset.unit}
            />
          )}

          {activeTab === 'methodology' && (
            <MethodologyGuideView
              datasetName={activeDataset.name}
              unit={activeDataset.unit}
              audit={preprocessingResult.audit}
              modelResult={modelResult}
            />
          )}
        </main>
      </div>
    </div>
  );
}
