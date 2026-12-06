import { useState } from 'react';
import { resetBrandingPicture, uploadBrandingPicture } from '../api/reservationApi';

// Owner buttons to replace the logo and the background picture (or go back to the defaults).
export default function BrandingControls({ branding, onChange }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (action) => {
    setError('');
    setBusy(true);
    try {
      onChange(await action());
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const pick = (slot) => (e) => {
    const file = e.target.files[0];
    e.target.value = ''; // allow choosing the same file again
    if (file) run(() => uploadBrandingPicture(slot, file));
  };

  const items = [
    { slot: 'logo', change: 'Change logo', reset: 'Default logo' },
    { slot: 'hero', change: 'Change background', reset: 'Default background' },
  ];

  return (
    <div className="hero-edit">
      {error && <span role="alert" className="rounded-md bg-red-50 px-2 py-1 text-xs text-red-700">{error}</span>}
      {items.map(({ slot, change, reset }) => (
        <span key={slot} className="contents">
          <label className={`btn cursor-pointer ${busy ? 'pointer-events-none opacity-50' : ''}`}>
            {change}
            <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={pick(slot)} />
          </label>
          {branding[slot] && (
            <button type="button" className="btn" disabled={busy} onClick={() => run(() => resetBrandingPicture(slot))}>
              {reset}
            </button>
          )}
        </span>
      ))}
    </div>
  );
}
