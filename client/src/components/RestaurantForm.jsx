import { useState } from "react";

const CUISINES = ["Italian", "Japanese", "Mexican", "Indian", "French", "Thai", "Bangladeshi", "American", "Chinese", "Mediterranean"];

const blank = { name: "", location: "", logo: "", description: "", cuisineType: "", phone: "", email: "", website: "" };

export default function RestaurantForm({ initial, onSave, onClose }) {
  const [form, setForm] = useState({ ...blank, ...initial });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const isEdit = Boolean(initial._id);

  const set = (e) => setForm({ ...form, [e.target.name]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      await onSave(form);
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
