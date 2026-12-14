import { useState } from 'react';
import { BRAND } from '../constants';
import { authLogin, authRegister } from '../api/reservationApi';
import { saveAuthSession } from '../utils/authStorage';

export default function AuthPage({ restaurants = [], onAuthenticated }) {
  const [tab, setTab] = useState('login'); // 'login' | 'signup'
  const [role, setRole] = useState('customer'); // 'customer' | 'owner'
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Owner restaurant assignment on signup
  const [ownerRestMode, setOwnerRestMode] = useState('none'); // 'none' | 'existing' | 'new'
  const [restaurantId, setRestaurantId] = useState('');
  const [newRestName, setNewRestName] = useState('');
  const [newRestLocation, setNewRestLocation] = useState('');
  const [newRestCuisine, setNewRestCuisine] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const partnerRestaurants = restaurants.filter((r) => !r.isCentral);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (tab === 'signup' && !name.trim()) {
      return setError('Please enter your full name.');
    }
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
      return setError('Please enter a valid Gmail or email address.');
    }
    if (password.length < 6) {
      return setError('Password must be at least 6 characters.');
    }
    if (tab === 'signup' && role === 'owner') {
      if (ownerRestMode === 'existing' && !restaurantId) {
        return setError('Please select a restaurant or choose another option.');
      }
      if (ownerRestMode === 'new' && (!newRestName.trim() || !newRestLocation.trim())) {
        return setError('Enter both Restaurant Name and Location to create a new restaurant.');
      }
    }

    setSubmitting(true);
    try {
      let data;
      if (tab === 'login') {
        data = await authLogin({
          email: email.trim(),
          password,
          role,
        });
      } else {
        const payload = {
          name: name.trim(),
          email: email.trim(),
          password,
          role,
        };
        if (role === 'owner' && ownerRestMode === 'existing' && restaurantId) {
          payload.restaurantId = restaurantId;
        } else if (role === 'owner' && ownerRestMode === 'new') {
          payload.newRestaurant = {
            name: newRestName.trim(),
            location: newRestLocation.trim(),
            cuisineType: newRestCuisine.trim(),
          };
        }
        data = await authRegister(payload);
      }

      saveAuthSession(data);
      onAuthenticated(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-stone-100 px-4 py-10 text-stone-900">
      <div className="w-full max-w-md space-y-6 rounded-2xl border border-stone-200 bg-white p-7 shadow-xl">
        <div className="flex flex-col items-center text-center">
          <img src={BRAND.logo} alt={BRAND.name} className="h-12 w-auto object-contain" />
          <p className="mt-2 text-sm text-stone-600">
            Sign in or create an account to continue to Chef&apos;s Chair.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-1 rounded-xl border border-stone-200 bg-stone-50 p-1 text-sm font-semibold">
          <button
            type="button"
            onClick={() => {
              setTab('login');
              setError('');
            }}
            className={`rounded-lg py-2 transition ${
              tab === 'login' ? 'bg-pine text-white shadow-sm' : 'text-stone-600 hover:bg-stone-100'
            }`}
          >
            Log In
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('signup');
              setError('');
            }}
            className={`rounded-lg py-2 transition ${
              tab === 'signup' ? 'bg-pine text-white shadow-sm' : 'text-stone-600 hover:bg-stone-100'
            }`}
          >
            Sign Up
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <fieldset className="space-y-1.5">
            <legend className="text-xs font-semibold uppercase tracking-wider text-stone-500">
              Account Role
            </legend>
            <div className="grid grid-cols-2 gap-2">
              {[
                { id: 'customer', label: 'Customer' },
                { id: 'owner', label: 'Restaurant Owner' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setRole(opt.id);
                    setError('');
                  }}
                  className={`rounded-lg border px-3 py-2 text-sm font-semibold transition ${
                    role === opt.id
                      ? 'border-pine bg-pine-soft text-pine-dark'
                      : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </fieldset>

          {tab === 'signup' && (
            <div>
              <label htmlFor="auth-name" className="mb-1 block text-xs font-semibold text-stone-700">
                Full Name
              </label>
              <input
                id="auth-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your full name"
                className="input"
                required
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="mb-1 block text-xs font-semibold text-stone-700">
              Gmail Address
            </label>
            <input
              id="auth-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@gmail.com"
              className="input"
              required
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="mb-1 block text-xs font-semibold text-stone-700">
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 6 characters"
              className="input"
              required
            />
          </div>

          {tab === 'signup' && role === 'owner' && (
            <div className="space-y-3 rounded-xl border border-stone-200 bg-stone-50 p-3.5">
              <p className="text-xs font-semibold uppercase tracking-wider text-stone-600">
                Restaurant Setup (Optional)
              </p>
              <select
                value={ownerRestMode}
                onChange={(e) => setOwnerRestMode(e.target.value)}
                className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm"
              >
                <option value="none">Choose / add restaurant later in dashboard</option>
                {partnerRestaurants.length > 0 && (
                  <option value="existing">Link to an existing partner restaurant</option>
                )}
                <option value="new">Create a new partner restaurant</option>
              </select>

              {ownerRestMode === 'existing' && (
                <select
                  value={restaurantId}
                  onChange={(e) => setRestaurantId(e.target.value)}
                  className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm"
                  required
                >
                  <option value="">Select restaurant…</option>
                  {partnerRestaurants.map((r) => (
                    <option key={r._id} value={r._id}>
                      {r.name} ({r.location})
                    </option>
                  ))}
                </select>
              )}

              {ownerRestMode === 'new' && (
                <div className="space-y-2">
                  <input
                    type="text"
                    value={newRestName}
                    onChange={(e) => setNewRestName(e.target.value)}
                    placeholder="Restaurant Name"
                    className="input"
                    required
                  />
                  <input
                    type="text"
                    value={newRestLocation}
                    onChange={(e) => setNewRestLocation(e.target.value)}
                    placeholder="Location / Area"
                    className="input"
                    required
                  />
                  <input
                    type="text"
                    value={newRestCuisine}
                    onChange={(e) => setNewRestCuisine(e.target.value)}
                    placeholder="Cuisine type (optional)"
                    className="input"
                  />
                </div>
              )}
            </div>
          )}

          {error && (
            <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-pine px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-pine-dark disabled:opacity-50"
          >
            {submitting
              ? tab === 'login'
                ? 'Signing in…'
                : 'Creating account…'
              : tab === 'login'
              ? `Log In as ${role === 'owner' ? 'Restaurant Owner' : 'Customer'}`
              : `Sign Up as ${role === 'owner' ? 'Restaurant Owner' : 'Customer'}`}
          </button>
        </form>
      </div>
    </div>
  );
}
