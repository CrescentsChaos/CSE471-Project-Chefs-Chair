import { useState } from 'react';
import { DIETARY_TAGS, SPECIAL_OPTIONS } from '../constants';

// Popup form used for both "Add dish" and "Edit dish".
//   dish = null  -> add mode
//   dish = {...} -> edit mode (fields are pre-filled)
// onSave(formData) must return a Promise; if it throws, the message is shown in the form.
export default function DishFormModal({ dish, categories, defaultCategoryId, onSave, onClose }) {
  const [form, setForm] = useState({
    name: dish?.name || '',
    description: dish?.description || '',
    price: dish?.price ?? '',
    category: dish?.category || defaultCategoryId || categories[0]?._id || '',
    dietaryTags: dish?.dietaryTags || [],
    specialType: dish?.specialType || 'none',
    isAvailable: dish?.isAvailable ?? true,
  });
  const [imageFile, setImageFile] = useState(null);
  const [removeImage, setRemoveImage] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const set = (field, value) => setForm((f) => ({ ...f, [field]: value }));
  const toggleTag = (tag) =>
    set('dietaryTags', form.dietaryTags.includes(tag) ? form.dietaryTags.filter((t) => t !== tag) : [...form.dietaryTags, tag]);

  // What to show in the picture box: new file > existing image > nothing
  const preview = imageFile ? URL.createObjectURL(imageFile) : !removeImage && dish?.image ? dish.image : '';

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!form.name.trim()) return setError('Enter a dish name');
    if (form.price === '' || Number(form.price) < 0) return setError('Enter a price of 0 or more');
    if (!form.category) return setError('Create a category first, then add the dish');

    const fd = new FormData();
    fd.append('name', form.name);
    fd.append('description', form.description);
    fd.append('price', form.price);
    fd.append('category', form.category);
    fd.append('dietaryTags', JSON.stringify(form.dietaryTags));
    fd.append('specialType', form.specialType);
    fd.append('isAvailable', form.isAvailable);
    if (imageFile) fd.append('image', imageFile);
    if (removeImage) fd.append('removeImage', 'true');

    setSaving(true);
    try {
      await onSave(fd);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-20 flex items-start justify-center overflow-y-auto bg-black/40 p-4" role="dialog" aria-modal="true">
      <form onSubmit={handleSubmit} className="my-8 w-full max-w-lg space-y-4 rounded-lg bg-white p-6 shadow-xl">
        <h2 className="font-display text-2xl">{dish ? 'Edit dish' : 'Add a dish'}</h2>

        <div>
          <label className="label" htmlFor="dish-name">Name</label>
          <input id="dish-name" className="input" value={form.name} onChange={(e) => set('name', e.target.value)} maxLength={80} />
        </div>

        <div>
          <label className="label" htmlFor="dish-desc">Description</label>
          <textarea id="dish-desc" rows={3} className="input" value={form.description} onChange={(e) => set('description', e.target.value)} maxLength={500} />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="dish-price">Price (৳)</label>
            <input id="dish-price" type="number" min="0" step="1" className="input" value={form.price} onChange={(e) => set('price', e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="dish-cat">Category</label>
            <select id="dish-cat" className="input" value={form.category} onChange={(e) => set('category', e.target.value)}>
              {categories.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
            </select>
          </div>
        </div>

        <fieldset>
          <legend className="label">Dietary tags</legend>
          <div className="flex flex-wrap gap-2">
            {DIETARY_TAGS.map((tag) => (
              <label key={tag} className={`cursor-pointer rounded-full border px-3 py-1 text-sm ${form.dietaryTags.includes(tag) ? 'border-pine bg-pine text-white' : 'border-stone-300 bg-white text-stone-700'}`}>
                <input type="checkbox" className="sr-only" checked={form.dietaryTags.includes(tag)} onChange={() => toggleTag(tag)} />
                {tag}
              </label>
            ))}
          </div>
        </fieldset>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="dish-special">Special</label>
            <select id="dish-special" className="input" value={form.specialType} onChange={(e) => set('specialType', e.target.value)}>
              {SPECIAL_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
          <label className="flex cursor-pointer items-center gap-2 self-end pb-2 text-sm">
            <input type="checkbox" checked={form.isAvailable} onChange={(e) => set('isAvailable', e.target.checked)} />
            Available to order
          </label>
        </div>

        <div>
          <label className="label" htmlFor="dish-image">Photo (JPG, PNG or WEBP, up to 2 MB)</label>
          {preview && (
            <div className="mb-2 flex items-center gap-3">
              <img src={preview} alt="Dish preview" className="h-20 w-20 rounded-md object-cover" />
              <button type="button" className="btn-ghost" onClick={() => { setImageFile(null); setRemoveImage(true); }}>Remove photo</button>
            </div>
          )}
          <input id="dish-image" type="file" accept="image/jpeg,image/png,image/webp" className="text-sm"
            onChange={(e) => { setImageFile(e.target.files[0] || null); setRemoveImage(false); }} />
        </div>

        {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={saving}>{saving ? 'Saving…' : dish ? 'Save changes' : 'Add dish'}</button>
        </div>
      </form>
    </div>
  );
}
