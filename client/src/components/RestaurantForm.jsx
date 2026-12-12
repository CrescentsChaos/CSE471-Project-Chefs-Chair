import { useState } from "react";
import { geoSearch } from "../api/reservationApi";

const CUISINES = ["Italian", "Japanese", "Mexican", "Indian", "French", "Thai", "Bangladeshi", "American", "Chinese", "Mediterranean"];

const blank = {
  name: "",
  location: "",
  logo: "",
  description: "",
  cuisineType: "",
  phone: "",
  email: "",
  website: "",
  latitude: "",
  longitude: "",
  deliveryRadiusKm: 10,
  deliveryBaseFee: 30,
  deliveryFeePerKm: 10,
};

// null (no value saved yet) -> empty text box
const text = (v) => (v === null || v === undefined ? "" : v);
const numberOrNull = (v) => (v === "" || v === null || v === undefined ? null : Number(v));

export default function RestaurantForm({ initial, onSave, onClose }) {
  const [form, setForm] = useState({ ...blank, ...initial });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locateMsg, setLocateMsg] = useState("");
  const isEdit = Boolean(initial._id);

  const set = (e) => setForm({ ...form, [e.target.name]: e.target.value });

  // Find the map position (latitude / longitude) of the address with the free geocoding service
  const locate = async () => {
    setLocating(true);
    setLocateMsg("");
    try {
      const found = await geoSearch(form.location);
      if (!found[0]) return setLocateMsg("Address not found on the map. Try a more specific address or enter the coordinates.");
      setForm((f) => ({ ...f, latitude: found[0].latitude, longitude: found[0].longitude }));
      setLocateMsg(`Found: ${found[0].label}`);
    } catch (err) {
      setLocateMsg(err.message);
    } finally {
      setLocating(false);
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const payload = { ...form };
      if (form.isCentral) {
        // the central venue does not deliver food
        ["latitude", "longitude", "deliveryRadiusKm", "deliveryBaseFee", "deliveryFeePerKm"].forEach((k) => delete payload[k]);
      } else {
        payload.latitude = numberOrNull(form.latitude);
        payload.longitude = numberOrNull(form.longitude);
        payload.deliveryRadiusKm = numberOrNull(form.deliveryRadiusKm);
        payload.deliveryBaseFee = numberOrNull(form.deliveryBaseFee);
        payload.deliveryFeePerKm = numberOrNull(form.deliveryFeePerKm);
      }
      await onSave(payload);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="modal" onSubmit={submit}>
        <h2>{isEdit ? "Edit restaurant" : "Add restaurant"}</h2>

        <label>
          Name
          <input name="name" value={form.name} onChange={set} required autoFocus />
        </label>
        <label>
          Location
          <input name="location" value={form.location} onChange={set} placeholder="Street, city" required />
        </label>

        <div className="row">
          <label>
            Cuisine type
            <input name="cuisineType" value={form.cuisineType} onChange={set} list="cuisines" />
            <datalist id="cuisines">
              {CUISINES.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </label>
          <label>
            Phone number
            <input name="phone" type="tel" value={form.phone} onChange={set} />
          </label>
        </div>

        <div className="row">
          <label>
            Email
            <input name="email" type="email" value={form.email} onChange={set} />
          </label>
          <label>
            Website
            <input name="website" value={form.website} onChange={set} placeholder="example.com" />
          </label>
        </div>

        {!form.isCentral && (
          <fieldset className="space-y-3 rounded-xl border border-stone-200 p-3">
            <legend className="px-1 text-xs font-semibold uppercase tracking-wider text-stone-500">
              Delivery area
            </legend>
            <div className="row">
              <label>
                Latitude
                <input name="latitude" type="number" step="any" min="-90" max="90" value={text(form.latitude)} onChange={set} placeholder="23.8103" />
              </label>
              <label>
                Longitude
                <input name="longitude" type="number" step="any" min="-180" max="180" value={text(form.longitude)} onChange={set} placeholder="90.4125" />
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn" onClick={locate} disabled={locating || form.location.trim().length < 3}>
                {locating ? "Searching…" : "Find on map from address"}
              </button>
              <span className="text-xs text-stone-500">{locateMsg || "Left empty, it is looked up from the location when you save."}</span>
            </div>
            <div className="row">
              <label>
                Delivery radius (km)
                <input name="deliveryRadiusKm" type="number" step="any" min="0.1" value={text(form.deliveryRadiusKm)} onChange={set} />
              </label>
              <label>
                Base delivery fee
                <input name="deliveryBaseFee" type="number" step="any" min="0" value={text(form.deliveryBaseFee)} onChange={set} />
              </label>
            </div>
            <label>
              Fee per km
              <input name="deliveryFeePerKm" type="number" step="any" min="0" value={text(form.deliveryFeePerKm)} onChange={set} />
            </label>
          </fieldset>
        )}

        <label>
          Logo URL
          <input name="logo" value={form.logo} onChange={set} placeholder="https://…/logo.png" />
        </label>
        <label>
          Description
          <textarea name="description" value={form.description} onChange={set} rows="3" />
        </label>

        {error && (
          <p className="banner" role="alert">
            {error}
          </p>
        )}

        <div className="actions end">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={saving}>
            {saving ? "Saving…" : isEdit ? "Save changes" : "Add restaurant"}
          </button>
        </div>
      </form>
    </div>
  );
}
