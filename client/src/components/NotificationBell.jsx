import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchNotifications, markAllNotificationsRead, markNotificationRead } from '../api/reservationApi';

// In-app notifications for the current customer. Polls every 20 seconds.
// onOpenItem(notification) lets the app jump to the right page (e.g. a waitlist offer -> My Reservations).
export default function NotificationBell({ onOpenItem }) {
  const [data, setData] = useState({ items: [], unreadCount: 0 });
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);

  const load = useCallback(() => {
    fetchNotifications().then(setData).catch(() => {});
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, 20000);
    return () => clearInterval(timer);
  }, [load]);

  // close when clicking elsewhere
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => boxRef.current && !boxRef.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const handleItem = async (n) => {
    if (!n.read) await markNotificationRead(n._id).catch(() => {});
    setOpen(false);
    load();
    if (onOpenItem) onOpenItem(n);
  };

  const handleReadAll = async () => {
    await markAllNotificationsRead().catch(() => {});
    load();
  };

  return (
    <div className="relative" ref={boxRef}>
      <button
        type="button"
        aria-label={`Notifications${data.unreadCount ? `, ${data.unreadCount} unread` : ''}`}
        onClick={() => {
          setOpen((o) => !o);
          load();
        }}
        className="relative rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-stone-700 hover:bg-stone-100"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {data.unreadCount > 0 && (
          <span className="absolute -right-1.5 -top-1.5 min-w-[18px] rounded-full bg-red-600 px-1 text-center text-[11px] font-bold leading-[18px] text-white">
            {data.unreadCount > 9 ? '9+' : data.unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 z-40 mt-2 w-80 max-w-[90vw] rounded-xl border border-stone-200 bg-white text-stone-900 shadow-xl">
          <div className="flex items-center justify-between border-b border-stone-200 px-3 py-2">
            <span className="text-sm font-semibold">Notifications</span>
            {data.unreadCount > 0 && (
              <button type="button" onClick={handleReadAll} className="text-xs font-medium text-pine hover:underline">
                Mark all read
              </button>
            )}
          </div>
          <ul className="max-h-80 overflow-y-auto">
            {data.items.length === 0 && <li className="px-3 py-6 text-center text-sm text-stone-500">Nothing yet.</li>}
            {data.items.map((n) => (
              <li key={n._id}>
                <button
                  type="button"
                  onClick={() => handleItem(n)}
                  className={`block w-full border-b border-stone-100 px-3 py-2.5 text-left hover:bg-stone-50 ${n.read ? '' : 'bg-pine-soft/60'}`}
                >
                  <span className="block text-sm font-semibold">{n.title}</span>
                  <span className="block text-xs text-stone-600">{n.message}</span>
                  <span className="mt-0.5 block text-[11px] text-stone-400">{new Date(n.createdAt).toLocaleString()}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
