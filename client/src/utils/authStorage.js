export const AUTH_KEY = 'ct_auth_session_v1';
export const AUTH_EVENT = 'ct_auth_changed';

export function loadAuthSession() {
  try {
    const raw = localStorage.getItem(AUTH_KEY);
    if (!raw) return { token: '', user: null };
    const parsed = JSON.parse(raw);
    if (!parsed?.token || !parsed?.user?.role) return { token: '', user: null };
    return { token: parsed.token, user: parsed.user };
  } catch {
    return { token: '', user: null };
  }
}

export function saveAuthSession({ token, user }) {
  const session = token && user ? { token, user } : { token: '', user: null };
  try {
    if (session.token && session.user) {
      localStorage.setItem(AUTH_KEY, JSON.stringify(session));
      // Prefill contact details for booking/order forms without overwriting existing phone
      const existingProfile = JSON.parse(localStorage.getItem('ct_customer_profile') || '{}');
      localStorage.setItem(
        'ct_customer_profile',
        JSON.stringify({
          phone: existingProfile.phone || '',
          name: user.name || existingProfile.name || '',
          email: user.email || existingProfile.email || '',
        })
      );
    } else {
      localStorage.removeItem(AUTH_KEY);
    }
  } catch {
    /* ignore storage unavailable */
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(AUTH_EVENT, { detail: session }));
  }
  return session;
}

export function clearAuthSession() {
  return saveAuthSession({ token: '', user: null });
}

export function getAuthHeaders() {
  const { token, user } = loadAuthSession();
  if (!token || !user) return {};
  return {
    Authorization: `Bearer ${token}`,
    'x-user-id': String(user.id || user._id),
    'x-user-role': user.role,
  };
}
