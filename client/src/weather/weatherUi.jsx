// WEATHER FEATURE - small pieces shared by the banner, the owner panel and the weather page.

export const OUTDOOR_AREAS = ['outdoor', 'rooftop']; // seating areas that depend on the weather

// Colours for each risk level
export const RISK_STYLES = {
  good: {
    box: 'border-emerald-200 border-l-emerald-500 bg-emerald-50/80 text-emerald-950',
    chip: 'bg-emerald-100 text-emerald-800',
    dot: 'bg-emerald-500',
    label: 'Great for outdoors',
  },
  caution: {
    box: 'border-amber-200 border-l-amber-500 bg-amber-50/80 text-amber-950',
    chip: 'bg-amber-100 text-amber-800',
    dot: 'bg-amber-500',
    label: 'Be prepared',
  },
  bad: {
    box: 'border-red-200 border-l-red-500 bg-red-50/80 text-red-950',
    chip: 'bg-red-100 text-red-800',
    dot: 'bg-red-500',
    label: 'Bad weather',
  },
};

// Emoji for the weather (based on OpenWeather condition ids)
export function weatherEmoji(slot) {
  const id = slot.weatherId;
  if (id >= 200 && id < 300) return '⛈️';
  if (id >= 300 && id < 400) return '🌦️';
  if (id >= 500 && id < 600) return '🌧️';
  if (id >= 600 && id < 700) return '❄️';
  if (id >= 700 && id < 800) return '🌫️';
  if (id === 800) return slot.isNight ? '🌙' : '☀️';
  return id === 801 || id === 802 ? '⛅' : '☁️';
}

// One-line verdict that is shown to the customer
export function verdict(slot) {
  if (slot.risk === 'bad') return 'Rain or severe weather is expected. An indoor table is the safer choice.';
  if (slot.risk === 'caution') return 'Weather may be uncomfortable outside. Consider an indoor table as a backup.';
  return 'Looks good for sitting outside.';
}

// Temperature · rain · wind as clean pill badges
export function WeatherStats({ slot, pillClass = 'bg-black/5', className = '' }) {
  const items = [`🌡️ ${slot.temp}°C`, `☔ ${slot.rainChance}% rain`, `💨 ${slot.windKmh} km/h`];
  return (
    <div className={`flex flex-wrap gap-1.5 text-xs font-medium ${className}`}>
      {items.map((text) => (
        <span key={text} className={`rounded-full px-2.5 py-0.5 ${pillClass}`}>
          {text}
        </span>
      ))}
    </div>
  );
}

// Where the forecast came from (the server tells us in `source`)
export const SOURCE_LABELS = {
  openweather: 'Live from OpenWeather · saved to MongoDB',
  database: 'Loaded from MongoDB (saved less than 15 min ago)',
  'database-backup': 'OpenWeather unreachable · showing last forecast saved in MongoDB',
};
