import { useState } from 'react';
import { BRAND } from '../constants';
import { authSetupRestaurant } from '../api/reservationApi';
import { saveAuthSession } from '../utils/authStorage';
import OwnerRestaurantSetup from '../components/OwnerRestaurantSetup';

// Shown to a restaurant owner who has not linked a restaurant yet (must choose or create one first)
export default function OwnerSetupPage({ restaurants, user, onDone, onLogout }) {
  const [choice, setChoice] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (!choice) return setError('Select your restaurant or create a new one to continue.');
    setSubmitting(true);
    setError('');
    try {
      const data = await authSetupRestaurant(choice);
      saveAuthSession(data);
      onDone(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-stone-100 px-4 py-10 text-stone-900">
      <form onSubmit={submit} className="w-full max-w-md space-y-5 rounded-2xl border border-stone-200 bg-white p-7 shadow-xl">
        <div className="flex flex-col items-center text-center">
          <img src={BRAND.logo} alt={BRAND.name} className="h-12 w-auto object-contain" />
          <h1 className="mt-3 text-lg font-semibold">Welcome, {user.name}</h1>
          <p className="mt-1 text-sm text-stone-600">Before you start, choose the restaurant you manage.</p>
        </div>
        <OwnerRestaurantSetup restaurants={restaurants} onChange={setChoice} />
        {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <button type="submit" disabled={submitting} className="w-full rounded-lg bg-pine px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-pine-dark disabled:opacity-50">
          {submitting ? 'Saving…' : 'Continue'}
        </button>
        <button type="button" onClick={onLogout} className="w-full text-center text-xs font-semibold text-stone-500 underline hover:text-stone-800">
          Log out
        </button>
      </form>
    </div>
  );
}
