import { useEffect, useState } from 'react';
import { fetchForecast } from './weatherApi';
import { OUTDOOR_AREAS, RISK_STYLES, WeatherStats, verdict, weatherEmoji } from './weatherUi';

// WEATHER FEATURE - shown on the booking page when an outdoor / rooftop seat is chosen.
export default function WeatherBanner({ restaurantId, date, time, seatingArea, onChooseIndoor }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const isOutdoor = OUTDOOR_AREAS.includes(seatingArea);

  useEffect(() => {
    if (!isOutdoor || !time) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    fetchForecast({ restaurantId, date, time })
      .then((d) => !cancelled && setData(d))
      .catch((e) => !cancelled && (setData(null), setError(e.message)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [isOutdoor, restaurantId, date, time]);

  if (!isOutdoor) return null;

  const notice = !time
    ? `🌤️ Pick a time to see the weather for your ${seatingArea} seat.`
    : loading
      ? 'Checking the weather…'
      : error
        ? `Weather is not available right now. (${error})`
        : data && !data.available
          ? `🌤️ ${data.message}`
          : '';

  if (notice) {
    return (
      <div className="rounded-xl border border-stone-200 bg-stone-50 px-4 py-3 text-sm text-stone-600">
        {notice}
      </div>
    );
  }
  if (!data) return null;

  const f = data.forecast;
  const style = RISK_STYLES[f.risk];

  return (
    <div className={`rounded-xl border border-l-4 p-4 text-sm shadow-sm ${style.box}`}>
      <div className="flex items-start gap-3">
        <span className="text-4xl leading-none">{weatherEmoji(f)}</span>
        <div className="flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider opacity-70">
              {seatingArea} · {date} {time}
            </p>
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${style.chip}`}>
              {style.label}
            </span>
          </div>
          <p className="font-display text-lg capitalize leading-snug">{f.description}</p>
          <WeatherStats slot={f} />
        </div>
      </div>

      <p className="mt-3 font-medium">{verdict(f)}</p>
      {f.warnings.length > 0 && <p className="mt-1 text-xs opacity-80">⚠️ {f.warnings.join(' · ')}</p>}

      {f.risk !== 'good' && onChooseIndoor && (
        <button
          type="button"
          onClick={onChooseIndoor}
          className="mt-3 rounded-lg bg-pine px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-pine-dark"
        >
          Switch to an indoor table →
        </button>
      )}
    </div>
  );
}
