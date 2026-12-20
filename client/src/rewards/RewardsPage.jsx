import { useCallback, useEffect, useState } from "react";
import { CURRENCY } from "../constants";
import { call } from "./api";
import { menuApi } from "../api/menuApi";
import { loadAuthSession } from "../utils/authStorage";

const box = "rounded-2xl border border-stone-200 bg-white p-5 shadow-sm space-y-3";
const input =
  "w-full rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm text-stone-900 focus:border-pine focus:outline-none focus:ring-1 focus:ring-pine";
const button =
  "rounded-lg bg-pine px-4 py-2 text-sm font-semibold text-white transition hover:bg-pine-dark";
const rates = {
  pointsPer100Taka: `Points earned per ${CURRENCY}100 spent`,
  pointsPerVisit: "Points per table visit",
  takaPer100Points: `${CURRENCY} value per 100 points`,
};

const EMPTY_FORM = {
  restaurant: "",
  code: "",
  discountType: "percent",
  percent: "15",
  flatAmount: "100",
  minOrder: "0",
  startDate: "",
  endDate: "",
  applicableDishes: [],
  isActive: true,
};

export default function RewardsPage({ restaurants = [], userRole }) {
  const effectiveRole = userRole || loadAuthSession().user?.role || "customer";
  const isAdmin = effectiveRole === "admin";
  const isOwner = effectiveRole === "owner" || isAdmin; // staff view (admin has every owner power)
  const myId = String(loadAuthSession().user?.id || "");

  const [me, setMe] = useState(null);
  const [promos, setPromos] = useState([]);
  const [message, setMessage] = useState(null); // { type: 'ok' | 'error', text }

  // Owner promo create / edit state
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [restaurantDishes, setRestaurantDishes] = useState([]);
  const [saving, setSaving] = useState(false);

  // admin: every partner restaurant; owner: only their own
  const partnerRestaurants = restaurants.filter((r) => !r.isCentral && (isAdmin || String(r.owner || "") === myId));

  const load = useCallback(() => {
    Promise.all([call("/rewards/me"), call("/rewards/promos", "GET", undefined, effectiveRole)])
      .then(([m, p]) => {
        setMe(m);
        setPromos(p);
      })
      .catch((e) => setMessage({ type: "error", text: e.message }));
  }, [effectiveRole]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!isOwner || !form.restaurant) {
      setRestaurantDishes([]);
      return;
    }
    menuApi
      .getOwnerMenu(form.restaurant)
      .then((menu) => {
        const list = (menu?.categories || []).flatMap((c) => c.dishes || []);
        setRestaurantDishes(list);
      })
      .catch(() => setRestaurantDishes([]));
  }, [isOwner, form.restaurant]);

  const nameOf = (id) => restaurants.find((r) => String(r._id) === String(id))?.name || "All Partner Restaurants";

  const handleSaveRates = async (e) => {
    e.preventDefault();
    setMessage(null);
    const body = Object.fromEntries(new FormData(e.target));
    try {
      await call("/rewards/settings", "PUT", body, "owner");
      setMessage({ type: "ok", text: "Reward rates updated." });
      load();
    } catch (err) {
      setMessage({ type: "error", text: err.message });
    }
  };

  const handleSavePromo = async (e) => {
    e.preventDefault();
    if (!isAdmin && !form.restaurant) {
      setMessage({ type: "error", text: "Choose which of your restaurants this discount is for." });
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      const payload = {
        restaurant: form.restaurant || null,
        code: form.code.trim().toUpperCase(),
        discountType: form.discountType,
        percent: form.discountType === "percent" ? Number(form.percent) : 0,
        flatAmount: form.discountType === "flat" ? Number(form.flatAmount) : 0,
        minOrder: Number(form.minOrder || 0),
        startDate: form.startDate,
        endDate: form.endDate,
        applicableDishes: form.restaurant ? form.applicableDishes : [],
        isActive: form.isActive,
      };
      if (editingId) {
        await call(`/rewards/promos/${editingId}`, "PUT", payload, "owner");
        setMessage({ type: "ok", text: "Discount updated." });
      } else {
        await call("/rewards/promos", "POST", payload, "owner");
        setMessage({ type: "ok", text: "Discount created." });
      }
      setEditingId(null);
      setForm(EMPTY_FORM);
      load();
    } catch (err) {
      setMessage({ type: "error", text: err.message });
    } finally {
      setSaving(false);
    }
  };

  const startEditPromo = (p) => {
    setEditingId(p._id);
    setForm({
      restaurant: p.restaurant ? String(p.restaurant) : "",
      code: p.code || "",
      discountType: p.discountType || "percent",
      percent: String(p.percent ?? 15),
      flatAmount: String(p.flatAmount ?? 100),
      minOrder: String(p.minOrder ?? 0),
      startDate: p.startDate ? new Date(p.startDate).toISOString().slice(0, 10) : "",
      endDate: p.endDate ? new Date(p.endDate).toISOString().slice(0, 10) : "",
      applicableDishes: (p.applicableDishes || []).map((d) => String(d._id || d)),
      isActive: p.isActive !== false,
    });
  };

  const togglePromoActive = async (p) => {
    setMessage(null);
    try {
      await call(`/rewards/promos/${p._id}`, "PATCH", { isActive: p.isActive === false }, "owner");
      setMessage({ type: "ok", text: p.isActive === false ? "Discount activated." : "Discount deactivated." });
      load();
    } catch (err) {
      setMessage({ type: "error", text: err.message });
    }
  };

  const deletePromo = async (p) => {
    if (!window.confirm(`Delete discount "${p.code || "Automatic discount"}"?`)) return;
    setMessage(null);
    try {
      await call(`/rewards/promos/${p._id}`, "DELETE", undefined, "owner");
      if (editingId === p._id) {
        setEditingId(null);
        setForm(EMPTY_FORM);
      }
      setMessage({ type: "ok", text: "Discount deleted." });
      load();
    } catch (err) {
      setMessage({ type: "error", text: err.message });
    }
  };

  const toggleDish = (dishId) => {
    setForm((prev) => ({
      ...prev,
      applicableDishes: prev.applicableDishes.includes(dishId)
        ? prev.applicableDishes.filter((id) => id !== dishId)
        : [...prev.applicableDishes, dishId],
    }));
  };

  if (!me) {
    return (
      <p className="p-6 text-center text-sm text-stone-500">
        {message?.text || "Loading rewards & discounts…"}
      </p>
    );
  }

  return (
    <main className="mx-auto max-w-3xl space-y-6 p-4 text-stone-900">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="font-display text-3xl">
            {isOwner ? "Owner Rewards & Discounts" : "Rewards & Discounts"}
          </h1>
          <p className="text-sm text-stone-600">
            {isOwner
              ? isAdmin
                ? "Configure loyalty point rates and manage promotional discounts for every restaurant."
                : "Manage promotional discounts for your own restaurant."
              : "Track your earned points, available promo codes, and redemption history."}
          </p>
        </div>
        {message && (
          <span
            role={message.type === "error" ? "alert" : "status"}
            className={`rounded-full px-3.5 py-1 text-xs font-semibold ${
              message.type === "error"
                ? "bg-red-50 text-red-700"
                : "bg-emerald-50 text-emerald-800"
            }`}
          >
            {message.text}
          </span>
        )}
      </div>

      {/* CUSTOMER VIEW ONLY */}
      {!isOwner && (
        <>
          <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-pine-dark to-pine p-6 text-white shadow-lg">
            <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-saffron/25 blur-2xl" />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-widest text-saffron-soft">
                Chef&apos;s Chair Loyalty Card
              </p>
              <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-xs backdrop-blur-sm">
                Earn {me.settings.pointsPer100Taka} pts / {CURRENCY}100 · Redeem 100 pts = {CURRENCY}
                {me.settings.takaPer100Points}
              </span>
            </div>
            <p className="mt-2 font-display text-5xl">
              {me.balance} <span className="text-lg font-normal text-white/80">points</span>
            </p>
            <p className="mt-1 text-sm text-white/90">
              Redemption value: {CURRENCY}
              {Math.round(((me.balance * me.settings.takaPer100Points) / 100) * 100) / 100}
            </p>
            <div className="mt-4 h-2 overflow-hidden rounded-full bg-white/20">
              <div
                className="h-2 rounded-full bg-saffron transition-all"
                style={{ width: `${me.balance % 100}%` }}
              />
            </div>
            <p className="mt-1.5 text-xs text-white/75">
              {100 - (me.balance % 100)} points to your next 100-point milestone
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="font-display text-xl">Available Discounts &amp; Promo Codes</h2>
            {!promos.length ? (
              <p className="rounded-xl border border-dashed border-stone-300 bg-white p-6 text-center text-sm text-stone-500">
                No active discounts available right now.
              </p>
            ) : (
              <div className="space-y-2.5">
                {promos.map((p) => {
                  const badge =
                    p.discountType === "flat"
                      ? `${CURRENCY}${p.flatAmount} OFF`
                      : `${p.percent}% OFF`;
                  const dishNames = (p.applicableDishes || []).map((d) => d.name).filter(Boolean);
                  return (
                    <div
                      key={p._id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-dashed border-saffron/70 bg-saffron-soft/70 p-4"
                    >
                      <div className="flex items-center gap-3">
                        <span className="rounded-lg bg-saffron px-2.5 py-1 text-xs font-bold text-white">
                          {badge}
                        </span>
                        <div>
                          <p className="text-sm font-semibold text-stone-900">
                            {p.code || "Automatic discount"}
                          </p>
                          <p className="text-xs text-stone-600">
                            {nameOf(p.restaurant)} · min {CURRENCY}
                            {p.minOrder || 0} · valid {new Date(p.startDate).toLocaleDateString()} –{" "}
                            {new Date(p.endDate).toLocaleDateString()}
                          </p>
                          {dishNames.length > 0 && (
                            <p className="text-[11px] font-medium text-pine-dark">
                              Applies to: {dishNames.join(", ")}
                            </p>
                          )}
                        </div>
                      </div>
                      <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-amber-900">
                        Apply at Cart / Checkout
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="space-y-3">
            <h2 className="font-display text-xl">Redemption History</h2>
            {!me.redemptions?.length ? (
              <p className="rounded-xl border border-dashed border-stone-300 bg-white p-6 text-center text-sm text-stone-500">
                You haven&apos;t redeemed any promo codes or reward points yet.
              </p>
            ) : (
              <div className="space-y-2">
                {me.redemptions.map((r) => (
                  <div
                    key={r._id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white p-3.5 text-sm shadow-sm"
                  >
                    <div>
                      <p className="font-semibold text-stone-800">
                        Order #{String(r.order?._id || r.order || "").slice(-6)}
                        {r.promoCode ? ` · Code ${r.promoCode}` : ""}
                      </p>
                      <p className="text-xs text-stone-500">
                        {new Date(r.createdAt).toLocaleDateString()} · Status:{" "}
                        {r.order?.status || "Placed"}
                      </p>
                    </div>
                    <div className="text-right text-xs">
                      {r.promoDiscount > 0 && (
                        <p className="font-semibold text-emerald-700">
                          Promo saved: -{CURRENCY}
                          {r.promoDiscount}
                        </p>
                      )}
                      {r.pointsUsed > 0 && (
                        <p className="font-semibold text-pine">
                          {r.pointsUsed} pts used (-{CURRENCY}
                          {r.pointsDiscount})
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {/* OWNER VIEW ONLY */}
      {isOwner && (
        <>
          {isAdmin && (
          <form onSubmit={handleSaveRates} className={box}>
            <h2 className="font-display text-xl">Reward Rates</h2>
            <div className="grid gap-3 sm:grid-cols-3">
              {Object.entries(rates).map(([key, label]) => (
                <label key={key} className="block text-xs font-medium text-stone-600">
                  {label}
                  <input
                    name={key}
                    type="number"
                    min="0"
                    step="0.5"
                    defaultValue={me.settings[key]}
                    className={`mt-1 ${input}`}
                    required
                  />
                </label>
              ))}
            </div>
            <button type="submit" className={button}>
              Save Reward Rates
            </button>
          </form>
          )}

          <form onSubmit={handleSavePromo} className={box}>
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl">
                {editingId ? "Edit Discount" : "Create Discount / Promo Code"}
              </h2>
              {editingId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(null);
                    setForm(EMPTY_FORM);
                  }}
                  className="text-xs font-semibold text-stone-600 underline hover:text-stone-900"
                >
                  Cancel Edit
                </button>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-stone-600">Restaurant Scope</label>
              <select
                value={form.restaurant}
                onChange={(e) => setForm({ ...form, restaurant: e.target.value, applicableDishes: [] })}
                className={input}
              >
                <option value="">{isAdmin ? "All Partner Restaurants" : "Select your restaurant…"}</option>
                {partnerRestaurants.map((r) => (
                  <option key={r._id} value={r._id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-600">
                  Promo Code (empty = automatic)
                </label>
                <input
                  value={form.code}
                  onChange={(e) => setForm({ ...form, code: e.target.value })}
                  placeholder="e.g. SAVE20"
                  className={`${input} uppercase`}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-600">Discount Type</label>
                <select
                  value={form.discountType}
                  onChange={(e) => setForm({ ...form, discountType: e.target.value })}
                  className={input}
                >
                  <option value="percent">Percentage Off (%)</option>
                  <option value="flat">Flat Amount Off ({CURRENCY})</option>
                </select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {form.discountType === "percent" ? (
                <div>
                  <label className="mb-1 block text-xs font-medium text-stone-600">Percent Off (%)</label>
                  <input
                    type="number"
                    min="1"
                    max="100"
                    value={form.percent}
                    onChange={(e) => setForm({ ...form, percent: e.target.value })}
                    className={input}
                    required
                  />
                </div>
              ) : (
                <div>
                  <label className="mb-1 block text-xs font-medium text-stone-600">
                    Flat Discount ({CURRENCY})
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={form.flatAmount}
                    onChange={(e) => setForm({ ...form, flatAmount: e.target.value })}
                    className={input}
                    required
                  />
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-stone-600">
                  Minimum Order ({CURRENCY})
                </label>
                <input
                  type="number"
                  min="0"
                  value={form.minOrder}
                  onChange={(e) => setForm({ ...form, minOrder: e.target.value })}
                  className={input}
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-medium text-stone-600">
                Starts
                <input
                  type="date"
                  value={form.startDate}
                  onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                  className={`mt-1 ${input}`}
                  required
                />
              </label>
              <label className="block text-xs font-medium text-stone-600">
                Ends
                <input
                  type="date"
                  value={form.endDate}
                  onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                  className={`mt-1 ${input}`}
                  required
                />
              </label>
            </div>

            {form.restaurant && restaurantDishes.length > 0 && (
              <div className="space-y-1.5 rounded-lg border border-stone-200 bg-stone-50 p-3">
                <p className="text-xs font-semibold text-stone-700">
                  Applicable Dishes (leave unchecked to apply to all dishes in this restaurant)
                </p>
                <div className="flex flex-wrap gap-2">
                  {restaurantDishes.map((d) => {
                    const checked = form.applicableDishes.includes(String(d._id));
                    return (
                      <label
                        key={d._id}
                        className={`flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${
                          checked
                            ? "border-pine bg-pine-soft font-semibold text-pine-dark"
                            : "border-stone-300 bg-white text-stone-700"
                        }`}
                      >
                        <input
                          type="checkbox"
                          className="accent-pine"
                          checked={checked}
                          onChange={() => toggleDish(String(d._id))}
                        />
                        {d.name}
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-700">
              <input
                type="checkbox"
                className="accent-pine"
                checked={form.isActive}
                onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
              />
              Discount is active
            </label>

            <button type="submit" disabled={saving} className={button}>
              {saving ? "Saving…" : editingId ? "Update Discount" : "Create Discount"}
            </button>
          </form>

          <section className="space-y-3">
            <h2 className="font-display text-xl">Manage Discounts ({promos.length})</h2>
            {!promos.length ? (
              <p className="rounded-xl border border-dashed border-stone-300 bg-white p-6 text-center text-sm text-stone-500">
                No discounts created yet.
              </p>
            ) : (
              <div className="space-y-2.5">
                {promos.map((p) => {
                  const badge =
                    p.discountType === "flat"
                      ? `${CURRENCY}${p.flatAmount} OFF`
                      : `${p.percent}% OFF`;
                  const active = p.isActive !== false;
                  const dishNames = (p.applicableDishes || []).map((d) => d.name).filter(Boolean);
                  return (
                    <div
                      key={p._id}
                      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 ${
                        active
                          ? "border-amber-300 bg-saffron-soft/60"
                          : "border-stone-200 bg-stone-100 opacity-75"
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <span className="rounded-lg bg-saffron px-2.5 py-1 text-xs font-bold text-white">
                          {badge}
                        </span>
                        <div>
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-semibold text-stone-900">
                              {p.code || "Automatic discount"}
                            </p>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                active
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-stone-200 text-stone-600"
                              }`}
                            >
                              {active ? "Active" : "Inactive"}
                            </span>
                          </div>
                          <p className="text-xs text-stone-600">
                            {nameOf(p.restaurant)} · min {CURRENCY}
                            {p.minOrder || 0} · {new Date(p.startDate).toLocaleDateString()} –{" "}
                            {new Date(p.endDate).toLocaleDateString()}
                          </p>
                          {dishNames.length > 0 && (
                            <p className="text-[11px] text-stone-600">
                              Dishes: {dishNames.join(", ")}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => startEditPromo(p)}
                          className="rounded-md border border-stone-300 bg-white px-2.5 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => togglePromoActive(p)}
                          className="rounded-md border border-stone-300 bg-white px-2.5 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                        >
                          {active ? "Deactivate" : "Activate"}
                        </button>
                        <button
                          type="button"
                          onClick={() => deletePromo(p)}
                          className="rounded-md border border-red-200 bg-white px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-50"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}
