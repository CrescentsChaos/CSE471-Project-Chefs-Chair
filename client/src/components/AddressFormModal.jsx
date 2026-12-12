import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { createAddress, geoReverse, geoSearch, updateAddress } from '../api/reservationApi';

const DEFAULT_CENTER = [23.8103, 90.4125]; // Dhaka
const PIN_ICON = L.divIcon({ className: 'cc-pin', html: '<span></span>', iconSize: [28, 28], iconAnchor: [14, 34] });

// Add or edit a delivery address.
// The customer types and picks an auto-complete suggestion, or clicks / drags the pin on the map.
// Either way the latitude / longitude are stored with the address.
// NOTE: this is deliberately NOT a <form>, because it opens on top of the order forms (forms cannot be nested).
export default function AddressFormModal({ initial, isFirst, onClose, onSaved }) {
  const editing = Boolean(initial?._id);
  const [label, setLabel] = useState(initial?.label || '');
  const [address, setAddress] = useState(initial?.address || '');
  const [coords, setCoords] = useState(
    initial?.latitude != null ? { lat: initial.latitude, lng: initial.longitude } : null
  );
  const [isDefault, setIsDefault] = useState(Boolean(initial?.isDefault) || isFirst);
  const [suggestions, setSuggestions] = useState([]);
  const [searching, setSearching] = useState(false);
  const [searchMsg, setSearchMsg] = useState('');
  const [pinMsg, setPinMsg] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const mapEl = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const searchTimer = useRef(null);
  const searchSeq = useRef(0);
  const reverseSeq = useRef(0);
  const pinHandler = useRef(null);

  // Pin dropped or dragged on the map: remember the coordinates and look up the address text
  pinHandler.current = async (lat, lng) => {
    setCoords({ lat, lng });
    setError('');
    setSuggestions([]);
    setSearchMsg('');
    clearTimeout(searchTimer.current);
    searchSeq.current += 1; // drop any suggestion request still running
    const seq = ++reverseSeq.current;
    setPinMsg('Looking up the address for this pin…');
    try {
      const found = await geoReverse(lat, lng);
      if (seq !== reverseSeq.current) return;
      if (found.label) setAddress(found.label);
      setPinMsg(found.label ? '' : 'No address found for this spot. Type the address yourself; the pin location is kept.');
    } catch (e) {
      if (seq !== reverseSeq.current) return;
      setPinMsg('The address text could not be looked up. Type it yourself; the pin location is kept.');
    }
  };

  // Build the map once
  useEffect(() => {
    const map = L.map(mapEl.current).setView(
      coords ? [coords.lat, coords.lng] : DEFAULT_CENTER,
      coords ? 16 : 12
    );
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    map.on('click', (e) => pinHandler.current(e.latlng.lat, e.latlng.lng));
    mapRef.current = map;
    setTimeout(() => map.invalidateSize(), 100);
    return () => {
      clearTimeout(searchTimer.current);
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the pin on the map in sync with the coordinates
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !coords) return;
    if (!markerRef.current) {
      const marker = L.marker([coords.lat, coords.lng], { draggable: true, icon: PIN_ICON }).addTo(map);
      marker.on('dragend', () => {
        const p = marker.getLatLng();
        pinHandler.current(p.lat, p.lng);
      });
      markerRef.current = marker;
    } else {
      markerRef.current.setLatLng([coords.lat, coords.lng]);
    }
  }, [coords]);

  // Typing in the address box: debounced auto-complete (the free service allows ~1 request per second)
  const onAddressChange = (value) => {
    setAddress(value);
    setError('');
    setPinMsg('');
    clearTimeout(searchTimer.current);
    const text = value.trim();
    if (text.length < 3) {
      searchSeq.current += 1;
      setSuggestions([]);
      setSearchMsg('');
      setSearching(false);
      return;
    }
    searchTimer.current = setTimeout(async () => {
      const seq = ++searchSeq.current;
      setSearching(true);
      setSearchMsg('');
      try {
        const list = await geoSearch(text);
        if (seq !== searchSeq.current) return;
        setSuggestions(list);
        if (list.length === 0) setSearchMsg('No match found. Try different words, or click the map to drop a pin.');
      } catch (e) {
        if (seq !== searchSeq.current) return;
        setSuggestions([]);
        setSearchMsg(e.message);
      } finally {
        if (seq === searchSeq.current) setSearching(false);
      }
    }, 700);
  };

  const pickSuggestion = (s) => {
    clearTimeout(searchTimer.current);
    searchSeq.current += 1;
    reverseSeq.current += 1;
    setAddress(s.label);
    setCoords({ lat: s.latitude, lng: s.longitude });
    setSuggestions([]);
    setSearchMsg('');
    setPinMsg('');
    setError('');
    mapRef.current?.setView([s.latitude, s.longitude], 16);
  };

  const save = async () => {
    setError('');
    if (!address.trim()) return setError('Enter the delivery address.');
    if (!coords) return setError('Pick a suggestion from the list or click the map to drop a pin, so we know where to deliver.');
    setSaving(true);
    try {
      const payload = {
        label: label.trim(),
        address: address.trim(),
        latitude: coords.lat,
        longitude: coords.lng,
        isDefault,
      };
      const saved = editing ? await updateAddress(initial._id, payload) : await createAddress(payload);
      onSaved(saved);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-black/50 p-4 text-stone-900"
      role="dialog"
      aria-modal="true"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="my-6 w-full max-w-lg space-y-4 rounded-2xl bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-stone-200 pb-3">
          <h2 className="font-display text-xl">{editing ? 'Edit address' : 'Add a delivery address'}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-md border border-stone-300 px-2.5 py-1 text-sm text-stone-600 hover:bg-stone-100"
          >
            ✕
          </button>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-stone-700" htmlFor="addr-label">
            Label (optional)
          </label>
          <input
            id="addr-label"
            className="input"
            placeholder="Home, Office…"
            maxLength={40}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
        </div>

        <div className="relative">
          <label className="mb-1 block text-xs font-medium text-stone-700" htmlFor="addr-text">
            Address
          </label>
          <input
            id="addr-text"
            className="input"
            placeholder="Start typing, e.g. road, area, landmark"
            maxLength={300}
            autoComplete="off"
            value={address}
            onChange={(e) => onAddressChange(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
          />
          {searching && <p className="mt-1 text-[11px] text-stone-500">Searching…</p>}
          {searchMsg && <p className="mt-1 text-[11px] text-amber-700">{searchMsg}</p>}
          {suggestions.length > 0 && (
            <ul className="absolute z-[1000] mt-1 max-h-56 w-full overflow-y-auto rounded-md border border-stone-300 bg-white text-sm shadow-lg">
              {suggestions.map((s, i) => (
                <li key={`${s.latitude},${s.longitude},${i}`}>
                  <button
                    type="button"
                    onClick={() => pickSuggestion(s)}
                    className="block w-full px-3 py-2 text-left hover:bg-pine-soft"
                  >
                    {s.label}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <p className="mb-1 text-xs font-medium text-stone-700">
            Or drop a pin: click the map, then drag the pin to the exact spot
          </p>
          <div ref={mapEl} className="isolate z-0 h-64 w-full rounded-lg border border-stone-300" />
          <p className="mt-1 text-[11px] text-stone-500">
            {coords
              ? `Pin at ${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`
              : 'No location chosen yet.'}
            {pinMsg ? ` · ${pinMsg}` : ''}
          </p>
          <p className="text-[11px] text-stone-500">
            You can edit the address text afterwards (for example to add a flat or house number).
          </p>
        </div>

        <div className="flex items-center gap-2 text-sm">
          <input
            id="addr-default"
            type="checkbox"
            className="!h-4 !w-4 !p-0"
            checked={isDefault}
            disabled={isFirst || Boolean(initial?.isDefault)}
            onChange={(e) => setIsDefault(e.target.checked)}
          />
          <label htmlFor="addr-default" className="!block !text-sm !font-normal !text-stone-700">
            Make this my default address
          </label>
        </div>

        {error && (
          <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 border-t border-stone-200 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={save}
            disabled={saving}
            className="rounded-md bg-pine px-4 py-2 text-sm font-semibold text-white hover:bg-pine-dark disabled:opacity-50"
          >
            {saving ? 'Saving…' : editing ? 'Save address' : 'Add address'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
