import { useEffect, useState } from "react";
import { call } from "./api";
import { getDevCustomer } from "../api/reservationApi";

// Shows the average rating; click to read, write or reply
export default function ReviewButton({ restaurantId, dishId, owner }) {
  const [data, setData] = useState({ reviews: [], average: 0, count: 0 });
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [error, setError] = useState("");
  const as = owner ? "owner" : "customer";

  const load = () => call(`/reviews?restaurantId=${restaurantId}${dishId ? `&dishId=${dishId}` : ""}`)
    .then(setData).catch((e) => setError(e.message));
  useEffect(() => { load(); }, [restaurantId, dishId]);
  const send = (path, method, body) => call(path, method, body, as).then(() => { setError(""); load(); }).catch((e) => setError(e.message));

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1 rounded-full bg-saffron-soft px-2.5 py-0.5 text-xs font-semibold text-amber-900 transition hover:bg-amber-100"
      >
        <span className="text-saffron">★</span>
        {data.count ? `${data.average.toFixed(1)} (${data.count})` : "No reviews"}
      </button>

      {open && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-4 text-stone-900 backdrop-blur-sm">
          <div className="max-h-[85vh] w-full max-w-md space-y-3 overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <div>
                <h2 className="font-display text-xl">Reviews</h2>
                <p className="text-xs text-stone-500">
                  {data.count ? `★ ${data.average.toFixed(1)} average · ${data.count} review${data.count > 1 ? "s" : ""}` : "Be the first to review"}
                </p>
              </div>
              <button type="button" onClick={() => setOpen(false)} className="rounded-full p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700">✕</button>
            </div>

            {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}

            {!owner && data.allowed && (
              <div className="space-y-2 rounded-xl bg-pine-soft/70 p-3.5">
                <div className="flex gap-1">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      type="button"
                      key={n}
                      onClick={() => setRating(n)}
                      aria-label={`${n} stars`}
                      className={`text-2xl transition hover:scale-110 ${n <= rating ? "text-saffron" : "text-stone-300"}`}
                    >
                      ★
                    </button>
                  ))}
                </div>
                <textarea
                  maxLength={300}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Share your experience…"
                  className="w-full rounded-lg border border-stone-300 bg-white p-2.5 text-sm focus:border-pine focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => send("/reviews", "POST", { restaurantId, dishId, rating, comment })}
                  className="rounded-lg bg-pine px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-pine-dark"
                >
                  Save my review
                </button>
              </div>
            )}

            {!owner && !data.allowed && (
              <p className="rounded-lg bg-stone-50 px-3 py-2 text-xs text-stone-500">
                You can review after a completed order or visit.
              </p>
            )}

            <div className="space-y-2">
              {data.reviews.map((r) => (
                <div key={r._id} className="space-y-1 rounded-xl bg-stone-50 p-3 text-sm">
                  <p className="text-saffron tracking-wide">{"★".repeat(r.rating)}<span className="text-stone-300">{"★".repeat(5 - r.rating)}</span></p>
                  <p className="text-stone-800">{r.comment}</p>
                  {r.reply && <p className="mt-1.5 rounded-r-lg border-l-4 border-pine bg-white py-1 pl-2.5 pr-2 text-xs text-stone-600"><b>Owner:</b> {r.reply}</p>}
                  {owner && (
                    <button
                      type="button"
                      className="text-xs font-medium text-pine hover:underline"
                      onClick={() => { const reply = window.prompt("Your reply", r.reply); if (reply !== null) send(`/reviews/${r._id}/reply`, "PUT", { reply }); }}
                    >
                      Reply
                    </button>
                  )}
                  {!owner && r.customerId === getDevCustomer().id && (
                    <div className="flex gap-3 pt-1 text-xs">
                      <button type="button" className="font-medium text-stone-600 hover:underline" onClick={() => { setRating(r.rating); setComment(r.comment); }}>Edit</button>
                      <button type="button" className="font-medium text-red-700 hover:underline" onClick={() => send(`/reviews/${r._id}`, "DELETE")}>Delete</button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
