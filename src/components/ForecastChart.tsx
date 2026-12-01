import React, { useMemo, useState } from 'react';
import { CleanedObservation, ModelRunResult } from '../types/analytics';

interface ForecastChartProps {
  cleanedObservations: CleanedObservation[];
  modelResult: ModelRunResult;
  unit: string;
  confidenceLevel: 0.8 | 0.9 | 0.95;
}

interface HoverPayload {
  xIndex: number;
  timestamp: string;
  actual?: number;
  rawValue?: number | null;
  predicted: number;
  lower?: number;
  upper?: number;
  zone: 'Train' | 'Validation' | 'Forecast';
  status?: string;
}

function formatNum(val: number): string {
  if (Math.abs(val) >= 1000) return val.toLocaleString(undefined, { maximumFractionDigits: 1 });
  return val.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

export const ForecastChart: React.FC<ForecastChartProps> = ({
  cleanedObservations,
  modelResult,
  unit,
  confidenceLevel,
}) => {
  const [showConfidence, setShowConfidence] = useState(true);
  const [showRawPoints, setShowRawPoints] = useState(true);
  const [showTrainFit, setShowTrainFit] = useState(true);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 960;
  const height = 400;
  const pad = { top: 28, right: 28, bottom: 44, left: 68 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const { fittedSeries, futureForecast, splitIndex } = modelResult;
  const totalPoints = fittedSeries.length + futureForecast.length;

  const { minY, maxY, yTicks } = useMemo(() => {
    const vals: number[] = [];
    fittedSeries.forEach((p, i) => {
      vals.push(p.actual, p.predicted);
      const raw = cleanedObservations[i]?.rawValue;
      if (showRawPoints && raw !== null && raw !== undefined) vals.push(raw);
    });
    futureForecast.forEach((f) => {
      vals.push(f.predicted);
      if (showConfidence) vals.push(f.lower, f.upper);
    });

    const rawMin = vals.length ? Math.min(...vals) : 0;
    const rawMax = vals.length ? Math.max(...vals) : 100;
    const range = rawMax - rawMin || 10;
    const lo = rawMin - range * 0.08;
    const hi = rawMax + range * 0.08;

    const tickCount = 5;
    const ticks: number[] = [];
    for (let i = 0; i <= tickCount; i++) {
      ticks.push(lo + ((hi - lo) * i) / tickCount);
    }
    return { minY: lo, maxY: hi, yTicks: ticks };
  }, [fittedSeries, futureForecast, cleanedObservations, showConfidence, showRawPoints]);

  const xPos = (idx: number) => {
    if (totalPoints <= 1) return pad.left;
    return pad.left + (idx / (totalPoints - 1)) * plotW;
  };

  const yPos = (val: number) => {
    const span = maxY - minY || 1;
    return pad.top + plotH - ((val - minY) / span) * plotH;
  };

  // Build SVG path strings
  const actualPath = fittedSeries
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xPos(i).toFixed(1)} ${yPos(p.actual).toFixed(1)}`)
    .join(' ');

  const trainFitPath = fittedSeries
    .slice(0, splitIndex + 1)
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xPos(i).toFixed(1)} ${yPos(p.predicted).toFixed(1)}`)
    .join(' ');

  const testFitPath = fittedSeries
    .slice(Math.max(0, splitIndex - 1))
    .map((p, idx) => {
      const globalIdx = Math.max(0, splitIndex - 1) + idx;
      return `${idx === 0 ? 'M' : 'L'} ${xPos(globalIdx).toFixed(1)} ${yPos(p.predicted).toFixed(1)}`;
    })
    .join(' ');

  const forecastBridge =
    fittedSeries.length > 0 && futureForecast.length > 0
      ? [
          {
            index: fittedSeries.length - 1,
            predicted: fittedSeries[fittedSeries.length - 1].actual,
          },
          ...futureForecast.map((f) => ({ index: f.index, predicted: f.predicted })),
        ]
      : [];

  const forecastPath = forecastBridge
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xPos(pt.index).toFixed(1)} ${yPos(pt.predicted).toFixed(1)}`)
    .join(' ');

  // Confidence band polygon across future forecast
  const confidencePolygon = useMemo(() => {
    if (futureForecast.length === 0 || fittedSeries.length === 0) return '';
    const lastActual = fittedSeries[fittedSeries.length - 1];
    const upperPts = [
      `${xPos(lastActual.index).toFixed(1)},${yPos(lastActual.actual).toFixed(1)}`,
      ...futureForecast.map((f) => `${xPos(f.index).toFixed(1)},${yPos(f.upper).toFixed(1)}`),
    ];
    const lowerPts = [
      ...futureForecast
        .slice()
        .reverse()
        .map((f) => `${xPos(f.index).toFixed(1)},${yPos(f.lower).toFixed(1)}`),
      `${xPos(lastActual.index).toFixed(1)},${yPos(lastActual.actual).toFixed(1)}`,
    ];
    return [...upperPts, ...lowerPts].join(' ');
  }, [futureForecast, fittedSeries, minY, maxY]);

  const xAxisIndices = useMemo(() => {
    const count = 7;
    const step = Math.max(1, Math.floor((totalPoints - 1) / (count - 1)));
    const indices: number[] = [];
    for (let i = 0; i < totalPoints; i += step) indices.push(i);
    if (indices[indices.length - 1] !== totalPoints - 1) indices.push(totalPoints - 1);
    return indices;
  }, [totalPoints]);

  const getTimestampAt = (idx: number): string => {
    if (idx < fittedSeries.length) return fittedSeries[idx].timestamp;
    const f = futureForecast[idx - fittedSeries.length];
    return f ? f.timestamp : '';
  };

  const hoverData: HoverPayload | null = useMemo(() => {
    if (hoverIdx === null || hoverIdx < 0 || hoverIdx >= totalPoints) return null;
    if (hoverIdx < fittedSeries.length) {
      const pt = fittedSeries[hoverIdx];
      const obs = cleanedObservations[hoverIdx];
      return {
        xIndex: hoverIdx,
        timestamp: pt.timestamp,
        actual: pt.actual,
        rawValue: obs?.rawValue,
        predicted: pt.predicted,
        zone: pt.isTest ? 'Validation' : 'Train',
        status: obs?.status,
      };
    }
    const f = futureForecast[hoverIdx - fittedSeries.length];
    if (!f) return null;
    return {
      xIndex: hoverIdx,
      timestamp: f.timestamp,
      predicted: f.predicted,
      lower: f.lower,
      upper: f.upper,
      zone: 'Forecast',
    };
  }, [hoverIdx, totalPoints, fittedSeries, futureForecast, cleanedObservations]);

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    const ratio = (relX - pad.left) / plotW;
    const idx = Math.round(ratio * (totalPoints - 1));
    if (idx >= 0 && idx < totalPoints) {
      setHoverIdx(idx);
    } else {
      setHoverIdx(null);
    }
  };

  const splitX = xPos(splitIndex);
  const forecastStartX = xPos(Math.max(0, fittedSeries.length - 1));

  return (
    <div className="bg-white border border-slate-200 rounded-lg">
      {/* Toolbar header */}
      <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 border-b border-slate-200">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-slate-900 truncate">
            Historical Series &amp; Out-of-Sample Forecast
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {modelResult.modelName} <span aria-hidden="true">·</span> {fittedSeries.length} observed ({splitIndex} train, {fittedSeries.length - splitIndex} validation) <span aria-hidden="true">·</span> {futureForecast.length}-period projection ({unit})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs">
          <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer select-none whitespace-nowrap">
            <input
              type="checkbox"
              checked={showConfidence}
              onChange={(e) => setShowConfidence(e.target.checked)}
              className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            <span>{Math.round(confidenceLevel * 100)}% Confidence Band</span>
          </label>
          <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer select-none whitespace-nowrap">
            <input
              type="checkbox"
              checked={showTrainFit}
              onChange={(e) => setShowTrainFit(e.target.checked)}
              className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            <span>Train Fit Curve</span>
          </label>
          <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer select-none whitespace-nowrap">
            <input
              type="checkbox"
              checked={showRawPoints}
              onChange={(e) => setShowRawPoints(e.target.checked)}
              className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            <span>Cleaned / Outlier Markers</span>
          </label>
        </div>
      </div>

      {/* SVG Canvas */}
      <div className="relative px-4 pt-3 pb-2">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto block select-none overflow-visible"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverIdx(null)}
          role="img"
          aria-label="Time series predictive model and forecast chart"
        >
          {/* Validation Zone Background */}
          <rect
            x={splitX}
            y={pad.top}
            width={Math.max(0, forecastStartX - splitX)}
            height={plotH}
            fill="#FFFBEB"
            opacity="0.7"
          />

          {/* Future Forecast Zone Background */}
          <rect
            x={forecastStartX}
            y={pad.top}
            width={Math.max(0, pad.left + plotW - forecastStartX)}
            height={plotH}
            fill="#EFF6FF"
            opacity="0.65"
          />

          {/* Horizontal gridlines & Y ticks */}
          {yTicks.map((tick, i) => {
            const y = yPos(tick);
            return (
              <g key={i}>
                <line
                  x1={pad.left}
                  y1={y}
                  x2={pad.left + plotW}
                  y2={y}
                  stroke="#E2E8F0"
                  strokeDasharray={i === 0 ? undefined : '3 3'}
                />
                <text
                  x={pad.left - 10}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-500 text-[11px] font-mono tabular-nums"
                >
                  {formatNum(tick)}
                </text>
              </g>
            );
          })}

          {/* Zone Labels */}
          <text x={pad.left + 8} y={pad.top + 14} className="fill-slate-400 text-[10px] font-medium">
            Training Window
          </text>
          {forecastStartX - splitX > 65 && (
            <text x={splitX + 8} y={pad.top + 14} className="fill-amber-700 text-[10px] font-medium">
              Validation Holdout
            </text>
          )}
          <text x={forecastStartX + 8} y={pad.top + 14} className="fill-blue-700 text-[10px] font-medium">
            Forecast Horizon
          </text>

          {/* Split Vertical Dividers */}
          <line
            x1={splitX}
            y1={pad.top}
            x2={splitX}
            y2={pad.top + plotH}
            stroke="#D97706"
            strokeWidth="1.25"
            strokeDasharray="4 4"
          />
          <line
            x1={forecastStartX}
            y1={pad.top}
            x2={forecastStartX}
            y2={pad.top + plotH}
            stroke="#2563EB"
            strokeWidth="1.25"
            strokeDasharray="4 4"
          />

          {/* Confidence Interval Ribbon */}
          {showConfidence && confidencePolygon && (
            <polygon points={confidencePolygon} fill="#2563EB" fillOpacity="0.14" />
          )}

          {/* Train Fit Line */}
          {showTrainFit && (
            <path
              d={trainFitPath}
              fill="none"
              stroke="#64748B"
              strokeWidth="1.75"
              strokeDasharray="4 3"
            />
          )}

          {/* Validation Prediction Line */}
          <path
            d={testFitPath}
            fill="none"
            stroke="#D97706"
            strokeWidth="2.25"
          />

          {/* Historical Actual Cleaned Line */}
          <path
            d={actualPath}
            fill="none"
            stroke="#0F172A"
            strokeWidth="2.2"
          />

          {/* Future Forecast Line */}
          <path
            d={forecastPath}
            fill="none"
            stroke="#2563EB"
            strokeWidth="2.5"
          />

          {/* Forecast Points */}
          {futureForecast.map((f) => (
            <circle
              key={`fc-${f.step}`}
              cx={xPos(f.index)}
              cy={yPos(f.predicted)}
              r={2.8}
              fill="#2563EB"
              stroke="#FFFFFF"
              strokeWidth="1.2"
            />
          ))}

          {/* Raw / Imputed / Outlier Markers */}
          {showRawPoints &&
            cleanedObservations.map((obs) => {
              if (obs.status === 'imputed') {
                return (
                  <circle
                    key={`imp-${obs.index}`}
                    cx={xPos(obs.index)}
                    cy={yPos(obs.cleanedValue)}
                    r={4}
                    fill="#0D9488"
                    stroke="#FFFFFF"
                    strokeWidth="1.5"
                  />
                );
              }
              if (obs.isOutlier) {
                return (
                  <g key={`out-${obs.index}`}>
                    {obs.rawValue !== null && (
                      <circle
                        cx={xPos(obs.index)}
                        cy={yPos(obs.rawValue)}
                        r={4.2}
                        fill="none"
                        stroke="#DC2626"
                        strokeWidth="1.75"
                      />
                    )}
                    <circle
                      cx={xPos(obs.index)}
                      cy={yPos(obs.cleanedValue)}
                      r={3.5}
                      fill="#DC2626"
                      stroke="#FFFFFF"
                      strokeWidth="1.2"
                    />
                  </g>
                );
              }
              return null;
            })}

          {/* X Axis Ticks */}
          {xAxisIndices.map((idx) => (
            <text
              key={`x-${idx}`}
              x={xPos(idx)}
              y={pad.top + plotH + 20}
              textAnchor="middle"
              className="fill-slate-500 text-[11px] font-mono tabular-nums"
            >
              {getTimestampAt(idx)}
            </text>
          ))}

          {/* Hover Crosshair */}
          {hoverData && (
            <g>
              <line
                x1={xPos(hoverData.xIndex)}
                y1={pad.top}
                x2={xPos(hoverData.xIndex)}
                y2={pad.top + plotH}
                stroke="#475569"
                strokeWidth="1"
              />
              <circle
                cx={xPos(hoverData.xIndex)}
                cy={yPos(hoverData.predicted)}
                r={4.5}
                fill={hoverData.zone === 'Forecast' ? '#2563EB' : '#D97706'}
                stroke="#FFFFFF"
                strokeWidth="1.5"
              />
              {hoverData.actual !== undefined && (
                <circle
                  cx={xPos(hoverData.xIndex)}
                  cy={yPos(hoverData.actual)}
                  r={4.5}
                  fill="#0F172A"
                  stroke="#FFFFFF"
                  strokeWidth="1.5"
                />
              )}
            </g>
          )}
        </svg>

        {/* Interactive Hover Readout Bar */}
        <div className="mt-2 pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-4 text-xs min-h-[34px]">
          {hoverData ? (
            <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums text-slate-700">
              <span className="font-semibold text-slate-900">{hoverData.timestamp}</span>
              <span className="text-slate-500">{hoverData.zone}</span>
              {hoverData.actual !== undefined && (
                <span>
                  Observed: <strong className="text-slate-900">{formatNum(hoverData.actual)} {unit}</strong>
                </span>
              )}
              <span>
                Predicted: <strong className="text-blue-700">{formatNum(hoverData.predicted)} {unit}</strong>
              </span>
              {hoverData.lower !== undefined && hoverData.upper !== undefined && (
                <span className="text-slate-500">
                  Interval: [{formatNum(hoverData.lower)} – {formatNum(hoverData.upper)}]
                </span>
              )}
              {hoverData.status && hoverData.status !== 'original' && (
                <span className="text-teal-700 font-sans">
                  Cleaning: {hoverData.status.replace('_', ' ')}
                </span>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-5 text-slate-600">
              <span className="inline-flex items-center gap-2">
                <span className="w-4 h-0.5 bg-slate-900 inline-block" /> Observed (Cleaned)
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="w-4 h-0.5 bg-amber-600 inline-block" /> Validation Prediction
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="w-4 h-0.5 bg-blue-600 inline-block" /> Future Forecast
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-teal-600 inline-block" /> Imputed Gap
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-red-600 inline-block" /> Outlier Corrected
              </span>
            </div>
          )}
          <span className="text-slate-400 hidden sm:inline">Hover chart to inspect values</span>
        </div>
      </div>
    </div>
  );
};
