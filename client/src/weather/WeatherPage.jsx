import { useEffect, useState } from 'react';
import { fetchOutlook } from './weatherApi';
import { WeatherStats, weatherEmoji, verdict } from './weatherUi';

// WEATHER FEATURE - the "Rooftop Weather Deck" page: pick a day and a time, see the forecast
// for outdoor / rooftop seating, then jump straight to booking.
const SKY = {
  good: 'from-sky-600 via-sky-500 to-cyan-400',
  caution: 'from-amber-600 via-amber-500 to-yellow-400',
  bad: 'from-slate-800 via-slate-700 to-slate-500',
};

const PAGE_BG = {
  good: 'from-sky-100/70 via-white to-cyan-50/70 border-sky-200/60',
  caution: 'from-amber-100/60 via-white to-orange-50/50 border-amber-200/60',
  bad: 'from-slate-200/80 via-stone-50 to-slate-100 border-slate-200',
};

// Lightweight live weather effects behind the Weather Deck (pure CSS, no libraries)
function WeatherEffects({ slot }) {
  const id = slot.weatherId;
  if (id >= 200 && id < 600) {
    return (
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <style>{`@keyframes wxFall { to { transform: translateY(560px); opacity: 0; } }`}</style>
        {Array.from({ length: 18 }).map((_, i) => (
          <span
            key={i}
            className="absolute -top-6 h-6 w-0.5 rotate-12 rounded-full bg-sky-500/30"
            style={{
              left: `${(i * 6 + 3) % 98}%`,
              animation: `wxFall ${0.8 + (i % 4) * 0.22}s linear ${(i % 5) * 0.18}s infinite`,
            }}
          />
        ))}
      </div>
    );
  }
  if (id === 800 && slot.isNight) {
    return (
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {[12, 28, 45, 68, 82, 91].map((left, i) => (
          <span
            key={left}
            className="absolute h-1.5 w-1.5 animate-pulse rounded-full bg-sky-400/50"
            style={{ left: `${left}%`, top: `${10 + (i % 3) * 14}%`, animationDelay: `${i * 0.3}s` }}
          />
        ))}
      </div>
    );
  }
  if (id === 800) {
    return <div className="pointer-events-none absolute -right-12 -top-12 h-64 w-64 animate-pulse rounded-full bg-amber-300/30 blur-3xl" />;
  }
  return <div className="pointer-events-none absolute -left-10 top-6 h-44 w-72 animate-pulse rounded-full bg-slate-300/30 blur-3xl" />;
}

const dayLabel = (date) =>
  new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

export default function WeatherPage({ restaurant, onReserve }) {
  const [outlook, setOutlook] = useState(null);
  const [error, setError] = useState('');
  const [dayIndex, setDayIndex] = useState(0);
  const [slotIndex, setSlotIndex] = useState(0);

  useEffect(() => {
    fetchOutlook(restaurant._id).then(setOutlook).catch((e) => setError(e.message));
  }, [restaurant._id]);

  if (error) return <p className="mx-auto max-w-3xl rounded-xl bg-red-50 p-4 text-sm text-red-700">{error}</p>;
  if (!outlook) {
    return (
      <div className="mx-auto max-w-3xl animate-pulse space-y-4">
        <div className="h-52 rounded-2xl bg-stone-200" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-28 rounded-xl bg-stone-200" />
          ))}
        </div>
      </div>
    );
  }
  if (outlook.days.length === 0) return <p className="text-center text-sm text-stone-500">No forecast available right now.</p>;

  const day = outlook.days[dayIndex] || outlook.days[0];
  const slot = day.slots[slotIndex] || day.slots[0];

  return (
    <div className={`relative mx-auto max-w-3xl overflow-hidden rounded-3xl border bg-gradient-to-b p-4 sm:p-6 shadow-sm space-y-5 text-stone-900 ${PAGE_BG[slot.risk]}`}>
      <WeatherEffects slot={slot} />
      {/* Big weather card - its colour follows the weather */}
      <div className={`rounded-2xl bg-gradient-to-br ${SKY[slot.risk]} p-6 text-white shadow-lg transition-all`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-widest text-white/80">
            Rooftop Weather Deck · {outlook.city || restaurant.name}
          </p>
          <span className="rounded-full bg-white/20 px-3 py-0.5 text-xs font-semibold backdrop-blur-sm">
            {dayLabel(day.date)} · {slot.time}
          </span>
        </div>

        <div className="mt-4 flex items-center gap-5">
          <span className="text-7xl drop-shadow">{weatherEmoji(slot)}</span>
          <div>
            <p className="text-5xl font-bold tracking-tight">{slot.temp}°C</p>
            <p className="mt-0.5 capitalize text-white/90">
              {slot.description} · feels like {slot.feelsLike}°C
            </p>
          </div>
        </div>

        <WeatherStats slot={slot} pillClass="bg-white/20 backdrop-blur-sm text-white" className="mt-4" />

        <p className="mt-4 rounded-xl bg-black/20 px-4 py-2.5 text-sm backdrop-blur-sm">
          {verdict(slot)}
          {slot.warnings.length > 0 && <span className="mt-0.5 block text-xs text-white/80">⚠️ {slot.warnings.join(' · ')}</span>}
        </p>
      </div>

      {/* Day tabs */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {outlook.days.map((d, i) => (
          <button
            key={d.date}
            onClick={() => (setDayIndex(i), setSlotIndex(0))}
            className={`shrink-0 rounded-full border px-4 py-1.5 text-sm font-medium transition ${
              i === dayIndex
                ? 'border-pine bg-pine text-white shadow-sm'
                : 'border-stone-200 bg-white text-stone-700 hover:border-pine/50'
            }`}
          >
            {dayLabel(d.date)}
          </button>
        ))}
      </div>

      {/* Time cards for the chosen day */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {day.slots.map((s, i) => (
          <button
            key={s.time}
            onClick={() => setSlotIndex(i)}
            className={`rounded-xl border bg-white p-3.5 text-center transition hover:-translate-y-0.5 hover:shadow-md ${
              s === slot ? 'border-sky-500 bg-sky-50/60 shadow-sm' : 'border-stone-200'
            }`}
          >
            <p className="text-sm font-semibold text-stone-800">{s.time}</p>
            <p className="my-1.5 text-3xl">{weatherEmoji(s)}</p>
            <p className="text-sm font-bold">{s.temp}°C</p>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-stone-100">
              <div className="h-full rounded-full bg-sky-500 transition-all" style={{ width: `${s.rainChance}%` }} />
            </div>
            <p className="mt-1 text-[11px] text-stone-500">{s.rainChance}% rain</p>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200 bg-white px-4 py-3 shadow-sm">
        <p className="text-xs text-stone-500">Forecast steps are every 3 hours, up to 5 days ahead.</p>
        {onReserve && (
          <button onClick={onReserve} className="rounded-lg bg-pine px-4 py-2 text-sm font-semibold text-white transition hover:bg-pine-dark">
            Reserve a Seat →
          </button>
        )}
      </div>
    </div>
  );
}
