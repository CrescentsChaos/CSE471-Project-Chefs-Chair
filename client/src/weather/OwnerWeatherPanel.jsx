import { useEffect, useState } from 'react';
import { fetchOwnerWeather, fetchWeatherLogs } from './weatherApi';
import { RISK_STYLES, SOURCE_LABELS, WeatherStats, weatherEmoji } from './weatherUi';

// WEATHER FEATURE - owner dashboard card: upcoming outdoor / rooftop reservations + their forecast.
export default function OwnerWeatherPanel({ restaurantId, refreshKey }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [db, setDb] = useState(null);
  const [showDb, setShowDb] = useState(false);

  const load = () => {
    setError('');
    fetchOwnerWeather(restaurantId)
      .then(setRows)
      .then(() => fetchWeatherLogs(restaurantId))
      .then(setDb)
      .catch((e) => setError(e.message));
  };

  useEffect(load, [restaurantId, refreshKey]);

  const risky = (rows || []).filter((r) => r.forecast && r.forecast.risk !== 'good').length;

  return (
    <div className="overflow-hidden rounded-xl border border-stone-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 bg-gradient-to-r from-sky-700 to-sky-500 px-4 py-3 text-white">
        <div>
          <h2 className="font-display text-lg">🌤️ Weather Watch · Outdoor & Rooftop</h2>
          <p className="text-xs text-sky-100">
            {risky > 0 ? `${risky} booking${risky > 1 ? 's' : ''} may be affected by weather` : 'Forecast for upcoming outdoor bookings'}
          </p>
        </div>
        <button onClick={load} className="rounded-lg bg-white/20 px-3 py-1 text-xs font-semibold backdrop-blur-sm transition hover:bg-white/30">
          ↻ Refresh
        </button>
      </div>

      <div className="divide-y divide-stone-100">
        {error && <p className="px-4 py-3 text-sm text-red-700">{error}</p>}
        {!error && rows === null && <p className="px-4 py-3 text-sm text-stone-500">Loading forecast…</p>}
        {rows && rows.length === 0 && (
          <p className="px-4 py-3 text-sm text-stone-500">No upcoming outdoor or rooftop reservations.</p>
        )}

        {(rows || []).map((r) => {
          const f = r.forecast;
          const risk = f ? RISK_STYLES[f.risk] : null;
          return (
            <div key={r._id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition hover:bg-stone-50/70">
              <div className="flex items-start gap-2.5 text-sm">
                <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${risk ? risk.dot : 'bg-stone-300'}`} />
                <div>
                  <p className="font-semibold text-stone-900">
                    {r.date} · {r.startTime} · {r.customerName}
                  </p>
                  <p className="text-xs capitalize text-stone-500">
                    {r.seatingArea} table {r.tableLabel} · {r.partySize} guests · {r.status}
                  </p>
                </div>
              </div>

              {f ? (
                <div className="flex items-center gap-3">
                  <span className="text-2xl">{weatherEmoji(f)}</span>
                  <div className="flex flex-col items-end gap-1">
                    <WeatherStats slot={f} className="justify-end" />
                    {f.warnings.length > 0 && <p className="text-xs text-red-700">⚠️ {f.warnings.join(' · ')}</p>}
                  </div>
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${risk.chip}`}>
                    {risk.label}
                  </span>
                </div>
              ) : (
                <span className="text-xs text-stone-400">Forecast available within 5 days</span>
              )}
            </div>
          );
        })}
      </div>

      {db && (
        <div className="border-t border-stone-100 bg-stone-50/80 px-4 py-2 text-xs text-stone-500">
          <button onClick={() => setShowDb(!showDb)} className="font-medium text-sky-700 hover:underline">
            🗄️ DB Cache: {db.savedForecasts} forecasts · {db.totalLookups} lookups {showDb ? '▲' : '▼'}
          </button>
          {showDb && (
            <ul className="mt-2 space-y-1 text-stone-600">
              {db.logs.map((l) => (
                <li key={l._id}>
                  {new Date(l.createdAt).toLocaleString()} · <b>{l.kind}</b>
                  {l.date ? ` ${l.date} ${l.time}` : ''}
                  {l.result ? ` → ${l.result.temp}°C, ${l.result.rainChance}% rain, ${l.result.risk}` : ''}
                  {l.resultCount !== undefined ? ` → ${l.resultCount} items` : ''} · {SOURCE_LABELS[l.source]}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
