import React from 'react';
import { DataQualityAudit, ModelRunResult } from '../types/analytics';

interface MethodologyGuideViewProps {
  datasetName: string;
  unit: string;
  audit: DataQualityAudit;
  modelResult: ModelRunResult;
}

export const MethodologyGuideView: React.FC<MethodologyGuideViewProps> = ({
  datasetName,
  unit,
  audit,
  modelResult,
}) => {
  const { metrics } = modelResult;

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="bg-white border border-slate-200 rounded-lg p-6">
        <h2 className="text-lg font-semibold text-slate-900">
          Predictive Modeling Workflow &amp; Concept Reference
        </h2>
        <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
          Every forecast generated in this workspace follows a four-stage statistical pipeline applied live to{' '}
          <strong className="text-slate-900">{datasetName}</strong>. Adjust controls in the left rail to observe how preprocessing choices and model complexity alter out-of-sample accuracy.
        </p>

        <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-6 pt-5 border-t border-slate-200">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              01. Data Cleaning &amp; Detrended Anomaly Detection
            </h3>
            <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
              Raw historical series often contain sensor dropouts, duplicate timestamps, and one-off spikes. Rather than applying a naive global Z-score—which mistakenly flags normal upward growth at the end of a series as an outlier—this pipeline first subtracts a linear trend baseline before computing Median Absolute Deviation (MAD) or IQR bounds.
            </p>
            <div className="mt-2.5 text-xs font-mono tabular-nums text-slate-700 bg-slate-50 border border-slate-200 rounded-md px-3 py-2">
              Active Audit: {audit.imputedCount} missing gaps imputed · {audit.outlierCount} outliers handled · {audit.duplicateCount} duplicates resolved
            </div>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              02. Chronological Train / Validation Split
            </h3>
            <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
              Unlike tabular cross-validation, time-series data cannot be randomly shuffled without leaking future information into the past. Models are strictly fit on the earliest{' '}
              <span className="font-mono tabular-nums">{modelResult.splitIndex}</span> observations and evaluated on the unseen trailing holdout window to measure genuine forecasting skill.
            </p>
            <div className="mt-2.5 text-xs font-mono tabular-nums text-slate-700 bg-slate-50 border border-slate-200 rounded-md px-3 py-2">
              Holdout Test RMSE: {metrics.testRmse.toFixed(2)} {unit} · Test MAPE: {metrics.testMape.toFixed(2)}%
            </div>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              03. Regression vs. Time-Series State Models
            </h3>
            <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
              <strong>OLS Linear &amp; Polynomial</strong> models express value as a deterministic function of time.{' '}
              <strong>Seasonal Fourier</strong> adds sine/cosine harmonics for repeating cycles.{' '}
              <strong>Holt-Winters</strong> updates level, slope, and seasonal indices exponentially as new points arrive, while{' '}
              <strong>Autoregressive AR(p)</strong> predicts each period directly from its own recent lags.
            </p>
            <div className="mt-2.5 text-xs font-mono tabular-nums text-slate-700 bg-slate-50 border border-slate-200 rounded-md px-3 py-2">
              Active Model: {modelResult.modelName} · AIC {metrics.aic.toFixed(1)}
            </div>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              04. Evaluating Residuals &amp; Uncertainty Cones
            </h3>
            <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
              An ideal model leaves behind white-noise residuals with near-zero mean and Durbin-Watson statistic near <span className="font-mono">2.0</span>. Future prediction intervals widen proportionally to{' '}
              <span className="font-mono">√h</span> as the forecast horizon extends further from observed history, reflecting compounding uncertainty.
            </p>
            <div className="mt-2.5 text-xs font-mono tabular-nums text-slate-700 bg-slate-50 border border-slate-200 rounded-md px-3 py-2">
              Durbin-Watson: {metrics.durbinWatson.toFixed(2)} · Residual SD: {metrics.residualStd.toFixed(2)} {unit}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
