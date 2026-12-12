import { useCallback, useEffect, useState } from 'react';
import { deleteAddress, fetchMyAddresses, setDefaultAddress } from '../api/reservationApi';
import AddressFormModal from '../components/AddressFormModal.jsx';

// "My Addresses": the customer's saved delivery addresses (add, edit, delete, set a default)
export default function CustomerAddressesPage() {
  const [addresses, setAddresses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState(null);
  const [form, setForm] = useState(null); // null = closed, {} = new, {...} = editing

  const load = useCallback(async () => {
    try {
      setAddresses(await fetchMyAddresses());
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const run = async (action, okText) => {
    setNotice(null);
    try {
      await action();
      await load();
      if (okText) setNotice({ type: 'ok', text: okText });
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    }
  };

  const remove = (a) => {
    if (!window.confirm(`Delete "${a.label || a.address}"? Orders already placed keep their address.`)) return;
    run(() => deleteAddress(a._id), 'Address deleted.');
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl">My delivery addresses</h2>
          <p className="text-sm text-stone-600">
            Save up to 10 addresses. The map location of each one is used to check the delivery area and the delivery fee.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setForm({})}
          className="rounded-md bg-pine px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-pine-dark"
        >
          + Add address
        </button>
      </div>

      {notice && (
        <p
          role={notice.type === 'error' ? 'alert' : 'status'}
          className={`rounded-md px-3 py-2 text-sm ${
            notice.type === 'error' ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-800'
          }`}
        >
          {notice.text}
        </p>
      )}

      {loading ? (
        <p className="text-sm text-stone-500">Loading addresses…</p>
      ) : addresses.length === 0 ? (
        <div className="rounded-xl border border-dashed border-stone-300 bg-white p-8 text-center">
          <p className="font-display text-xl">No saved addresses yet</p>
          <p className="mt-1 text-sm text-stone-600">Add your first delivery address.</p>
        </div>
      ) : (
        <ul className="space-y-3">
          {addresses.map((a) => (
            <li key={a._id} className="space-y-2 rounded-xl border border-stone-200 bg-white p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{a.label || 'Address'}</span>
                {a.isDefault && (
                  <span className="rounded-full bg-pine px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">
                    Default
                  </span>
                )}
              </div>
              <p className="text-sm text-stone-700">{a.address}</p>
              <p className="text-xs text-stone-500">
                Map location: {a.latitude.toFixed(5)}, {a.longitude.toFixed(5)}
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                {!a.isDefault && (
                  <button
                    type="button"
                    onClick={() => run(() => setDefaultAddress(a._id), 'Default address updated.')}
                    className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                  >
                    Set as default
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setForm(a)}
                  className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => remove(a)}
                  className="rounded-md border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                >
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {form && (
        <AddressFormModal
          initial={form._id ? form : null}
          isFirst={addresses.length === 0}
          onClose={() => setForm(null)}
          onSaved={() => {
            const wasEdit = Boolean(form._id);
            setForm(null);
            run(async () => {}, wasEdit ? 'Address updated.' : 'Address added.');
          }}
        />
      )}
    </div>
  );
}
