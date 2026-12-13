import { useEffect, useState } from "react";
import { call } from "./api";

const box = "rounded-2xl border border-stone-200 bg-white p-5 shadow-sm space-y-3";
const input = "w-full rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm text-stone-900 focus:border-pine focus:outline-none focus:ring-1 focus:ring-pine";
const button = "rounded-lg bg-pine px-4 py-2 text-sm font-semibold text-white transition hover:bg-pine-dark";
const rates = { pointsPer100Taka: "Points earned per ৳100", pointsPerVisit: "Points per visit", takaPer100Points: "৳ off per 100 points" };

export default function RewardsPage({ restaurants }) {
  const [role, setRole] = useState("customer");
  const [me, setMe] = useState(null);
  const [promos, setPromos] = useState([]);
  const [message, setMessage] = useState("");

  const load = () => Promise.all([call("/rewards/me"), call("/rewards/promos")])
    .then(([m, p]) => { setMe(m); setPromos(p); })
    .catch((e) => setMessage(e.message));
  useEffect(() => { load(); }, []);

  const send = (...args) => call(...args).then(() => { setMessage("Saved"); load(); }).catch((e) => setMessage(e.message));
  const submit = (path, method) => (e) => {
    e.preventDefault();
    send(path, method, Object.fromEntries(new FormData(e.target)), role);
  };
  const nameOf = (id) => restaurants.find((r) => r._id === id)?.name || "All restaurants";

  if (!me) return <p className="p-6 text-center text-sm text-stone-500">{message || "Loading rewards…"}</p>;
  return (
    <main className="mx-auto max-w-2xl space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1.5 rounded-full bg-stone-200/70 p-1">
          {["customer", "owner", "admin"].map((r) => (
            <button
              key={r}
              onClick={() => setRole(r)}
              className={`rounded-full px-4 py-1 text-xs font-semibold capitalize transition ${role === r ? "bg-pine text-white shadow-sm" : "text-stone-700 hover:bg-white/60"}`}
            >
              {r}
            </button>
          ))}
        </div>
        {message && <span className="rounded-full bg-pine-soft px-3 py-1 text-xs font-medium text-pine">{message}</span>}
      </div>

      {role === "customer" && (
        <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-pine-dark to-pine p-6 text-white shadow-lg">
          <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-saffron/25 blur-2xl" />
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-widest text-saffron-soft">Chef's Chair Loyalty Card</p>
            <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-xs backdrop-blur-sm">
              100 pts = ৳{me.settings.takaPer100Points}
            </span>
          </div>
          <p className="mt-2 font-display text-5xl">{me.balance} <span className="text-lg font-normal text-white/80">points</span></p>
          <p className="mt-1 text-sm text-white/90">Worth ৳{(me.balance * me.settings.takaPer100Points) / 100}</p>
          <div className="mt-4 h-2 overflow-hidden rounded-full bg-white/20">
            <div className="h-2 rounded-full bg-saffron transition-all" style={{ width: `${me.balance % 100}%` }} />
          </div>
          <p className="mt-1.5 text-xs text-white/75">{100 - (me.balance % 100)} points to your next 100</p>
        </section>
      )}

      {role === "admin" && (
        <form onSubmit={submit("/rewards/settings", "PUT")} className={box}>
          <h2 className="font-display text-xl">Reward rates</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            {Object.entries(rates).map(([key, label]) => (
              <label key={key} className="block text-xs font-medium text-stone-600">
                {label}
                <input name={key} type="number" min="0" defaultValue={me.settings[key]} className={`mt-1 ${input}`} />
              </label>
            ))}
          </div>
          <button className={button}>Save rates</button>
        </form>
      )}

      {role !== "customer" && (
        <form onSubmit={submit("/rewards/promos", "POST")} className={box}>
          <h2 className="font-display text-xl">New discount</h2>
          <select name="restaurant" className={input}>
            {role === "admin" && <option value="">All restaurants</option>}
            {restaurants.map((r) => <option key={r._id} value={r._id}>{r.name}</option>)}
          </select>
          <input name="code" placeholder="Code (leave empty for automatic discount)" className={input} />
          <div className="grid grid-cols-2 gap-2">
            <input name="percent" type="number" min="1" max="100" required placeholder="Percent off (%)" className={input} />
            <input name="minOrder" type="number" min="0" placeholder="Minimum order ৳" className={input} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs font-medium text-stone-600">Starts<input name="startDate" type="date" required className={`mt-1 ${input}`} /></label>
            <label className="block text-xs font-medium text-stone-600">Ends<input name="endDate" type="date" required className={`mt-1 ${input}`} /></label>
          </div>
          <button className={button}>Create discount</button>
        </form>
      )}

      <div className="space-y-2">
        {promos.map((p) => (
          <div key={p._id} className="flex items-center justify-between gap-3 rounded-xl border-2 border-dashed border-saffron/70 bg-saffron-soft/70 p-3.5">
            <div className="flex items-center gap-3">
              <span className="rounded-lg bg-saffron px-2.5 py-1 text-xs font-bold text-white">{p.percent}% OFF</span>
              <div>
                <p className="text-sm font-semibold text-stone-900">{p.code || "Automatic discount"}</p>
                <p className="text-xs text-stone-600">{nameOf(p.restaurant)} · min ৳{p.minOrder} · until {new Date(p.endDate).toLocaleDateString()}</p>
              </div>
            </div>
            {role !== "customer" && (
              <button className="rounded-md px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-100/70" onClick={() => send(`/rewards/promos/${p._id}`, "DELETE", undefined, role)}>
                Delete
              </button>
            )}
          </div>
        ))}
      </div>
    </main>
  );
}
