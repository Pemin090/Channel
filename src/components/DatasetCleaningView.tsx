import React, { useMemo, useState } from 'react';
import { Upload, Search, CheckCircle2, AlertTriangle } from 'lucide-react';
import {
  CleanedObservation,
  DataQualityAudit,
  RawObservation,
} from '../types/analytics';
import {
  buildObservationsFromCSV,
  ParsedCSVPreview,
  parseRawCSVText,
} from '../data/datasets';

interface DatasetCleaningViewProps {
  datasetName: string;
  unit: string;
  cleanedObservations: CleanedObservation[];
  audit: DataQualityAudit;
  onImportCustomDataset: (name: string, unit: string, observations: RawObservation[]) => void;
}

type TableFilter = 'all' | 'modified' | 'outliers' | 'missing';

function statusTextLabel(status: CleanedObservation['status']): {
  label: string;
  tone: string;
} {
  switch (status) {
    case 'imputed':
      return { label: 'Imputed', tone: 'text-teal-700 font-medium' };
    case 'outlier_clipped':
      return { label: 'Outlier Clipped', tone: 'text-red-700 font-medium' };
    case 'outlier_flagged':
      return { label: 'Outlier Flagged', tone: 'text-amber-700 font-medium' };
    case 'deduplicated':
      return { label: 'Deduplicated', tone: 'text-blue-700 font-medium' };
    case 'smoothed':
      return { label: 'Smoothed', tone: 'text-slate-700 font-medium' };
    default:
      return { label: 'Original', tone: 'text-slate-500' };
  }
}

export const DatasetCleaningView: React.FC<DatasetCleaningViewProps> = ({
  datasetName,
  unit,
  cleanedObservations,
  audit,
  onImportCustomDataset,
}) => {
  const [filter, setFilter] = useState<TableFilter>('all');
  const [search, setSearch] = useState('');
  const [csvPreview, setCsvPreview] = useState<ParsedCSVPreview | null>(null);
  const [csvName, setCsvName] = useState('Custom Dataset');
  const [csvUnit, setCsvUnit] = useState('Units');
  const [dateCol, setDateCol] = useState(0);
  const [valueCol, setValueCol] = useState(1);
  const [csvError, setCsvError] = useState<string | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return cleanedObservations.filter((row) => {
      if (filter === 'modified' && row.status === 'original') return false;
      if (filter === 'outliers' && !row.isOutlier) return false;
      if (filter === 'missing' && !row.wasMissing) return false;
      if (q && !row.timestamp.toLowerCase().includes(q) && !row.status.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [cleanedObservations, filter, search]);

  // SVG Before vs After Comparison Chart
  const svgW = 920;
  const svgH = 260;
  const pad = { top: 20, right: 24, bottom: 34, left: 64 };
  const plotW = svgW - pad.left - pad.right;
  const plotH = svgH - pad.top - pad.bottom;

  const { minY, maxY } = useMemo(() => {
    const vals: number[] = [];
    cleanedObservations.forEach((o) => {
      vals.push(o.cleanedValue);
      if (o.rawValue !== null) vals.push(o.rawValue);
    });
    const lo = vals.length ? Math.min(...vals) : 0;
    const hi = vals.length ? Math.max(...vals) : 100;
    const r = hi - lo || 10;
    return { minY: lo - r * 0.08, maxY: hi + r * 0.08 };
  }, [cleanedObservations]);

  const xPos = (i: number) =>
    cleanedObservations.length <= 1
      ? pad.left
      : pad.left + (i / (cleanedObservations.length - 1)) * plotW;

  const yPos = (v: number) =>
    pad.top + plotH - ((v - minY) / (maxY - minY || 1)) * plotH;

  const cleanPath = cleanedObservations
    .map((o, i) => `${i === 0 ? 'M' : 'L'} ${xPos(i).toFixed(1)} ${yPos(o.cleanedValue).toFixed(1)}`)
    .join(' ');

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvError(null);
    setImportNotice(null);
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = String(reader.result ?? '');
        const parsed = parseRawCSVText(text);
        setCsvPreview(parsed);
        setCsvName(file.name.replace(/\.csv$/i, ''));
        setDateCol(parsed.suggestedDateCol);
        setValueCol(parsed.suggestedValueCol);
      } catch (err) {
        setCsvError(err instanceof Error ? err.message : 'Unable to parse CSV file.');
      }
    };
    reader.readAsText(file);
  };

  const applyCustomCSV = () => {
    if (!csvPreview) return;
    const obs = buildObservationsFromCSV(csvPreview, dateCol, valueCol);
    if (obs.filter((o) => o.value !== null).length < 6) {
      setCsvError('Selected value column must contain at least 6 valid numeric rows.');
      return;
    }
    onImportCustomDataset(csvName || 'Custom Dataset', csvUnit || 'Units', obs);
    setImportNotice(`Loaded ${obs.length} observations from "${csvName}".`);
    setCsvPreview(null);
  };

  return (
    <div className="space-y-6">
      {/* Audit Summary Strip */}
      <div className="bg-white border border-slate-200 rounded-lg grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="p-4">
          <div className="text-xs text-slate-500">Raw vs Cleaned Rows</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
            {audit.cleanedCount} <span className="text-sm font-normal text-slate-400">/ {audit.rawCount}</span>
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {audit.duplicateCount} duplicates <span aria-hidden="true">·</span> {audit.droppedCount} dropped
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Missing Values Imputed</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-teal-700 mt-1">
            {audit.imputedCount} <span className="text-sm font-normal text-slate-400">of {audit.missingCount}</span>
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Completeness: {audit.rawCount ? (((audit.rawCount - audit.missingCount) / audit.rawCount) * 100).toFixed(1) : '100'}% raw
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Outliers Detected</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-red-700 mt-1">
            {audit.outlierCount}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Detrended anomaly scoring
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Cleaned Distribution</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
            {audit.mean.toFixed(2)} <span className="text-xs font-normal text-slate-500">± {audit.stdDev.toFixed(2)}</span>
          </div>
          <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            Range [{audit.min.toFixed(1)}, {audit.max.toFixed(1)}]
          </div>
        </div>
      </div>

      {/* Before vs After Preprocessing Comparison Chart */}
      <div className="bg-white border border-slate-200 rounded-lg">
        <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Before vs After Preprocessing ({datasetName})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Compares raw uncleaned measurements against the imputed, outlier-adjusted, and smoothed modeling series
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-slate-900 inline-block" /> Cleaned Series
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full border-2 border-red-600 inline-block" /> Raw Outlier
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-teal-600 inline-block" /> Imputed Gap
            </span>
          </div>
        </div>

        <div className="p-4">
          <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-auto block">
            {[0, 0.25, 0.5, 0.75, 1].map((t, idx) => {
              const v = minY + (maxY - minY) * t;
              const y = yPos(v);
              return (
                <g key={idx}>
                  <line x1={pad.left} y1={y} x2={pad.left + plotW} y2={y} stroke="#E2E8F0" strokeDasharray="3 3" />
                  <text x={pad.left - 8} y={y + 4} textAnchor="end" className="fill-slate-500 text-[11px] font-mono tabular-nums">
                    {v.toFixed(1)}
                  </text>
                </g>
              );
            })}

            {/* Connecting vertical stem where raw outlier differs from cleaned */}
            {cleanedObservations.map((o, i) => {
              if (o.rawValue !== null && Math.abs(o.rawValue - o.cleanedValue) > 1e-3) {
                return (
                  <g key={`diff-${i}`}>
                    <line
                      x1={xPos(i)}
                      y1={yPos(o.rawValue)}
                      x2={xPos(i)}
                      y2={yPos(o.cleanedValue)}
                      stroke="#DC2626"
                      strokeWidth="1.25"
                      strokeDasharray="2 2"
                    />
                    <circle
                      cx={xPos(i)}
                      cy={yPos(o.rawValue)}
                      r={4}
                      fill="#FFFFFF"
                      stroke="#DC2626"
                      strokeWidth="1.75"
                    />
                  </g>
                );
              }
              return null;
            })}

            <path d={cleanPath} fill="none" stroke="#0F172A" strokeWidth="2" />

            {cleanedObservations.map((o, i) =>
              o.status === 'imputed' ? (
                <circle key={`imp-${i}`} cx={xPos(i)} cy={yPos(o.cleanedValue)} r={4} fill="#0D9488" stroke="#FFFFFF" strokeWidth="1.2" />
              ) : o.isOutlier ? (
                <circle key={`cln-out-${i}`} cx={xPos(i)} cy={yPos(o.cleanedValue)} r={3.5} fill="#DC2626" stroke="#FFFFFF" strokeWidth="1.2" />
              ) : null
            )}

            {[0, Math.floor(cleanedObservations.length / 2), Math.max(0, cleanedObservations.length - 1)].map((idx) => (
              <text
                key={`tx-${idx}`}
                x={xPos(idx)}
                y={pad.top + plotH + 20}
                textAnchor="middle"
                className="fill-slate-500 text-[11px] font-mono tabular-nums"
              >
                {cleanedObservations[idx]?.timestamp ?? ''}
              </text>
            ))}
          </svg>
        </div>
      </div>

      {/* Custom CSV Import Panel */}
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Import Custom Historical CSV</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Upload any comma-separated time-series dataset (missing cells and outliers are preserved for preprocessing)
            </p>
          </div>
          <label className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 cursor-pointer transition-colors whitespace-nowrap shrink-0">
            <Upload className="w-3.5 h-3.5" />
            <span>Choose CSV File</span>
            <input type="file" accept=".csv,text/csv" onChange={handleFileUpload} className="hidden" />
          </label>
        </div>

        {csvError && (
          <div className="mt-3 flex items-center gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{csvError}</span>
          </div>
        )}

        {importNotice && (
          <div className="mt-3 flex items-center gap-2 text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md px-3 py-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{importNotice}</span>
          </div>
        )}

        {csvPreview && (
          <div className="mt-4 pt-4 border-t border-slate-200 grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
            <div>
              <label className="block text-xs text-slate-600 mb-1">Dataset Title</label>
              <input
                type="text"
                value={csvName}
                onChange={(e) => setCsvName(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-600 mb-1">Metric Unit</label>
              <input
                type="text"
                value={csvUnit}
                onChange={(e) => setCsvUnit(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-600 mb-1">Timestamp Column</label>
              <select
                value={dateCol}
                onChange={(e) => setDateCol(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
              >
                {csvPreview.headers.map((h, i) => (
                  <option key={i} value={i}>{h}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-600 mb-1">Target Numeric Column</label>
              <select
                value={valueCol}
                onChange={(e) => setValueCol(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
              >
                {csvPreview.headers.map((h, i) => (
                  <option key={i} value={i}>{h}</option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={applyCustomCSV}
                className="w-full px-3 py-1.5 text-xs font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap"
              >
                Load {csvPreview.rows.length} Rows
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Interactive Preprocessed Data Table */}
      <div className="bg-white border border-slate-200 rounded-lg">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-200">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {([
              { id: 'all', label: `All Rows (${cleanedObservations.length})` },
              { id: 'modified', label: 'Modified Only' },
              { id: 'outliers', label: `Outliers (${audit.outlierCount})` },
              { id: 'missing', label: `Imputed (${audit.imputedCount})` },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  filter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter timestamp or status..."
              className="pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-md w-56 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>

        <div className="overflow-x-auto max-h-96 overflow-y-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-slate-50 sticky top-0 border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-2.5 px-4 font-medium">#</th>
                <th className="py-2.5 px-4 font-medium">Timestamp</th>
                <th className="py-2.5 px-4 font-medium text-right">Raw Value ({unit})</th>
                <th className="py-2.5 px-4 font-medium text-right">Cleaned Value ({unit})</th>
                <th className="py-2.5 px-4 font-medium text-right">Delta</th>
                <th className="py-2.5 px-4 font-medium text-right">Detrended Z</th>
                <th className="py-2.5 px-4 font-medium">Preprocessing Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    No observations match the active filter criteria.
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => {
                  const st = statusTextLabel(row.status);
                  const delta =
                    row.rawValue !== null ? row.cleanedValue - row.rawValue : null;
                  return (
                    <tr key={row.index} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-2 px-4 font-mono tabular-nums text-slate-400">
                        {row.index + 1}
                      </td>
                      <td className="py-2 px-4 font-mono tabular-nums text-slate-900">
                        {row.timestamp}
                      </td>
                      <td className="py-2 px-4 font-mono tabular-nums text-right text-slate-600">
                        {row.rawValue === null ? (
                          <span className="text-slate-400 italic">missing</span>
                        ) : (
                          row.rawValue.toFixed(2)
                        )}
                      </td>
                      <td className="py-2 px-4 font-mono tabular-nums text-right font-medium text-slate-900">
                        {row.cleanedValue.toFixed(2)}
                      </td>
                      <td className="py-2 px-4 font-mono tabular-nums text-right text-slate-500">
                        {delta === null ? '—' : Math.abs(delta) < 0.005 ? '0.00' : `${delta > 0 ? '+' : ''}${delta.toFixed(2)}`}
                      </td>
                      <td className="py-2 px-4 font-mono tabular-nums text-right text-slate-600">
                        {row.zScore.toFixed(2)}
                      </td>
                      <td className={`py-2 px-4 ${st.tone}`}>{st.label}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
