import React, { useMemo } from 'react';
import { ModelRunResult } from '../types/analytics';

interface ResidualsDiagnosticsViewProps {
  modelResult: ModelRunResult;
  unit: string;
}

export const ResidualsDiagnosticsView: React.FC<ResidualsDiagnosticsViewProps> = ({
  modelResult,
  unit,
}) => {
  const { fittedSeries, metrics, residualBins, coefficients, equation, notes } = modelResult;

  // 1. Residuals Over Time Plot geometry
  const resBounds = useMemo(() => {
    const absMax = Math.max(1e-3, ...fittedSeries.map((f) => Math.abs(f.residual)));
    return absMax * 1.15;
  }, [fittedSeries]);

  // 2. Actual vs Predicted Parity Plot geometry
  const parityBounds = useMemo(() => {
    const vals = fittedSeries.flatMap((f) => [f.actual, f.predicted]);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const span = max - min || 1;
    return { min: min - span * 0.06, max: max + span * 0.06 };
  }, [fittedSeries]);

  // 3. Histogram max count
  const histMaxCount = useMemo(() => {
    return Math.max(1, ...residualBins.map((b) => Math.max(b.count, b.normalExpected)));
  }, [residualBins]);

  const dwLabel =
    metrics.durbinWatson < 1.5
      ? 'Positive Autocorrelation (structure remains in residuals)'
      : metrics.durbinWatson > 2.5
      ? 'Negative Autocorrelation'
      : 'Near-Independent Residuals (good specification)';

  const fitGapRatio =
    metrics.trainRmse > 1e-6 ? metrics.testRmse / metrics.trainRmse : 1;
  const generalizationNote =
    fitGapRatio > 1.65
      ? 'High test-to-train error ratio suggests possible overfitting or structural shift in the holdout window.'
      : fitGapRatio < 0.85
      ? 'Validation error is lower than training error (quiet holdout period).'
      : 'Train and test errors are well-balanced, indicating healthy generalization.';

  return (
    <div className="space-y-6">
      {/* Model Equation & Learned Parameters */}
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5 max-w-3xl">
            <div className="text-xs font-medium text-slate-500">Learned Mathematical Specification</div>
            <div className="font-mono text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-md px-3.5 py-2 overflow-x-auto">
              {equation}
            </div>
            <p className="text-xs text-slate-600 pt-1">{notes}</p>
          </div>
          <div className="text-right font-mono tabular-nums text-xs text-slate-600 space-y-1 shrink-0">
            <div>AIC: <strong className="text-slate-900">{metrics.aic.toFixed(1)}</strong></div>
            <div>Train RMSE: <strong className="text-slate-900">{metrics.trainRmse.toFixed(2)} {unit}</strong></div>
            <div>Test RMSE: <strong className="text-blue-700">{metrics.testRmse.toFixed(2)} {unit}</strong></div>
          </div>
        </div>

        <div className="mt-4 pt-4 border-t border-slate-100 overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="text-slate-500 border-b border-slate-200">
                <th className="py-2 pr-4 font-medium">Parameter</th>
                <th className="py-2 px-4 font-medium text-right">Fitted Estimate</th>
                <th className="py-2 pl-4 font-medium">Interpretation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {coefficients.map((coef) => (
                <tr key={coef.name}>
                  <td className="py-2 pr-4 font-mono font-medium text-slate-900">{coef.name}</td>
                  <td className="py-2 px-4 font-mono tabular-nums text-right text-blue-700">
                    {coef.value.toFixed(4)}
                  </td>
                  <td className="py-2 pl-4 text-slate-600">{coef.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Diagnostic Plots Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Plot 1: Residuals Over Time */}
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <h3 className="text-sm font-semibold text-slate-900">Residuals Over Time</h3>
          <p className="text-xs text-slate-500 mt-0.5">Actual minus Predicted ({unit})</p>
          <svg viewBox="0 0 360 220" className="w-full h-auto mt-3">
            {/* Zero baseline */}
            <line x1="44" y1="110" x2="344" y2="110" stroke="#94A3B8" strokeDasharray="3 3" />
            <text x="38" y="114" textAnchor="end" className="fill-slate-500 text-[10px] font-mono tabular-nums">0</text>
            <text x="38" y="24" textAnchor="end" className="fill-slate-400 text-[10px] font-mono tabular-nums">+{resBounds.toFixed(1)}</text>
            <text x="38" y="200" textAnchor="end" className="fill-slate-400 text-[10px] font-mono tabular-nums">-{resBounds.toFixed(1)}</text>

            {fittedSeries.map((pt, i) => {
              const x = 44 + (i / Math.max(1, fittedSeries.length - 1)) * 300;
              const y = 110 - (pt.residual / resBounds) * 88;
              return (
                <g key={i}>
                  <line
                    x1={x}
                    y1={110}
                    x2={x}
                    y2={y}
                    stroke={pt.isTest ? '#D97706' : '#64748B'}
                    strokeOpacity="0.45"
                    strokeWidth="1.2"
                  />
                  <circle
                    cx={x}
                    cy={y}
                    r={2.4}
                    fill={pt.isTest ? '#D97706' : '#0F172A'}
                  />
                </g>
              );
            })}
          </svg>
          <div className="mt-2 pt-2 border-t border-slate-100 text-xs text-slate-600 flex items-center justify-between">
            <span>Durbin-Watson: <strong className="font-mono tabular-nums text-slate-900">{metrics.durbinWatson.toFixed(2)}</strong></span>
            <span className="text-slate-500 truncate max-w-[170px]" title={dwLabel}>{dwLabel}</span>
          </div>
        </div>

        {/* Plot 2: Actual vs Predicted Parity */}
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <h3 className="text-sm font-semibold text-slate-900">Actual vs Predicted Parity</h3>
          <p className="text-xs text-slate-500 mt-0.5">Ideal fit lies along the 45° diagonal</p>
          <svg viewBox="0 0 360 220" className="w-full h-auto mt-3">
            {/* Diagonal y=x */}
            <line x1="48" y1="196" x2="340" y2="20" stroke="#2563EB" strokeWidth="1.4" strokeDasharray="4 3" />
            <line x1="48" y1="196" x2="340" y2="196" stroke="#E2E8F0" />
            <line x1="48" y1="20" x2="48" y2="196" stroke="#E2E8F0" />
            <text x="42" y="24" textAnchor="end" className="fill-slate-400 text-[10px] font-mono tabular-nums">{parityBounds.max.toFixed(0)}</text>
            <text x="42" y="196" textAnchor="end" className="fill-slate-400 text-[10px] font-mono tabular-nums">{parityBounds.min.toFixed(0)}</text>

            {fittedSeries.map((pt, i) => {
              const span = parityBounds.max - parityBounds.min || 1;
              const cx = 48 + ((pt.actual - parityBounds.min) / span) * 292;
              const cy = 196 - ((pt.predicted - parityBounds.min) / span) * 176;
              return (
                <circle
                  key={i}
                  cx={cx}
                  cy={cy}
                  r={3}
                  fill={pt.isTest ? '#D97706' : '#0F172A'}
                  fillOpacity="0.72"
                />
              );
            })}
          </svg>
          <div className="mt-2 pt-2 border-t border-slate-100 text-xs text-slate-600 flex items-center justify-between">
            <span>Train R²: <strong className="font-mono tabular-nums text-slate-900">{metrics.trainR2.toFixed(3)}</strong></span>
            <span>Test R²: <strong className="font-mono tabular-nums text-amber-700">{metrics.testR2.toFixed(3)}</strong></span>
          </div>
        </div>

        {/* Plot 3: Residual Distribution Histogram */}
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <h3 className="text-sm font-semibold text-slate-900">Residual Error Distribution</h3>
          <p className="text-xs text-slate-500 mt-0.5">Histogram vs theoretical Gaussian curve</p>
          <svg viewBox="0 0 360 220" className="w-full h-auto mt-3">
            <line x1="36" y1="192" x2="344" y2="192" stroke="#E2E8F0" />
            {residualBins.map((bin, i) => {
              const barW = 300 / Math.max(1, residualBins.length);
              const x = 40 + i * barW + 2;
              const barH = (bin.count / histMaxCount) * 158;
              return (
                <g key={i}>
                  <rect
                    x={x}
                    y={192 - barH}
                    width={Math.max(4, barW - 4)}
                    height={barH}
                    fill="#CBD5E1"
                    stroke="#94A3B8"
                    strokeWidth="0.75"
                    rx="2"
                  />
                  {i % 2 === 0 && (
                    <text
                      x={x + (barW - 4) / 2}
                      y={208}
                      textAnchor="middle"
                      className="fill-slate-500 text-[9px] font-mono tabular-nums"
                    >
                      {bin.label}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Normal Curve Overlay */}
            {residualBins.length > 1 && (
              <path
                d={residualBins
                  .map((bin, i) => {
                    const barW = 300 / residualBins.length;
                    const cx = 40 + i * barW + barW / 2;
                    const cy = 192 - (bin.normalExpected / histMaxCount) * 158;
                    return `${i === 0 ? 'M' : 'L'} ${cx.toFixed(1)} ${cy.toFixed(1)}`;
                  })
                  .join(' ')}
                fill="none"
                stroke="#2563EB"
                strokeWidth="2"
              />
            )}
          </svg>
          <div className="mt-2 pt-2 border-t border-slate-100 text-xs text-slate-600 flex items-center justify-between font-mono tabular-nums">
            <span>Mean: <strong className="text-slate-900">{metrics.residualMean.toFixed(2)}</strong></span>
            <span>SD: <strong className="text-slate-900">{metrics.residualStd.toFixed(2)}</strong></span>
            <span>Skew: <strong className="text-slate-900">{metrics.residualSkewness.toFixed(2)}</strong></span>
          </div>
        </div>
      </div>

      {/* Generalization Summary */}
      <div className="bg-white border border-slate-200 rounded-lg px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-sm font-semibold text-slate-900">Holdout Generalization Assessment</div>
          <p className="text-xs text-slate-600 mt-0.5">{generalizationNote}</p>
        </div>
        <div className="font-mono tabular-nums text-xs text-slate-700">
          Test / Train RMSE Ratio: <strong className="text-slate-900">{fitGapRatio.toFixed(2)}×</strong>
        </div>
      </div>
    </div>
  );
};
