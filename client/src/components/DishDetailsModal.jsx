import { useState } from 'react';
import { CURRENCY } from '../constants';
import { submitDishReview } from '../api/reservationApi';

const SPECIAL_LABEL = { daily: "Today's Special", seasonal: 'Seasonal Special' };

export default function DishDetailsModal({
  dish,
  isFavorite,
  onToggleFavorite,
  onAddToCart,
  onOpenMenu,
  onReviewed,
  onClose,
}) {
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const handleSubmitReview = async (e) => {
    e.preventDefault();
    setError('');
    setMsg('');
    setSubmitting(true);
    try {
      await submitDishReview({
        dishId: dish._id,
        rating: Number(rating),
        comment: comment.trim(),
      });
      setComment('');
      setMsg('Thanks! Your review has been posted.');
      if (onReviewed) await onReviewed();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4 text-stone-900"
      role="dialog"
      aria-modal="true"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="my-8 w-full max-w-xl space-y-5 rounded-2xl bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-stone-200 pb-4">
          <div className="flex items-start gap-3.5">
            {dish.image ? (
              <img src={dish.image} alt={dish.name} className="h-20 w-20 rounded-xl object-cover" />
            ) : (
              <div className="flex h-20 w-20 items-center justify-center rounded-xl bg-pine-soft font-display text-3xl text-pine">
                {dish.name.charAt(0)}
              </div>
            )}
            <div>
              <h2 className="font-display text-2xl">{dish.name}</h2>
              <p className="text-sm text-stone-600">
                {dish.restaurant?.name}
                {dish.categoryName ? ` · ${dish.categoryName}` : ''}
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold text-pine">
                  {CURRENCY}
                  {dish.price}
                </span>
                {dish.isSpecial && (
                  <span className="rounded-full bg-saffron-soft px-2 py-0.5 font-semibold text-saffron">
                    {SPECIAL_LABEL[dish.specialType] || 'Special'}
                  </span>
                )}
                <span className="rounded-full bg-stone-100 px-2 py-0.5 font-medium text-stone-700">
                  {dish.totalOrders || 0} ordered
                </span>
                <span className="rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-amber-800">
                  ★ {(dish.averageRating ?? dish.avgRating) ? (dish.averageRating ?? dish.avgRating).toFixed(1) : 'New'} ({dish.reviewCount || 0})
                </span>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dish details"
            className="rounded-md border border-stone-300 px-2.5 py-1 text-sm text-stone-600 hover:bg-stone-100"
          >
            ✕
          </button>
        </div>

        {dish.description && <p className="text-sm text-stone-700">{dish.description}</p>}

        {dish.dietaryTags?.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {dish.dietaryTags.map((tag) => (
              <span key={tag} className="rounded bg-pine-soft px-2 py-0.5 text-xs text-pine">
                {tag}
              </span>
            ))}
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onAddToCart(dish)}
            className="rounded-lg bg-pine px-4 py-2 text-sm font-semibold text-white hover:bg-pine-dark"
          >
            Add to Cart
          </button>
          <button
            type="button"
            onClick={() => onToggleFavorite(dish._id)}
            className={`rounded-lg border px-3.5 py-2 text-sm font-semibold transition ${
              isFavorite
                ? 'border-rose-300 bg-rose-50 text-rose-700'
                : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-50'
            }`}
          >
            {isFavorite ? '♥ Favorited' : '♡ Save Favorite'}
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenMenu(dish.restaurant?._id);
            }}
            className="rounded-lg border border-stone-300 bg-white px-3.5 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100"
          >
            View Restaurant Menu →
          </button>
        </div>

        <div className="space-y-3 border-t border-stone-200 pt-4">
          <h3 className="font-display text-lg">Customer Reviews ({dish.reviewCount || 0})</h3>

          {!(dish.reviews || dish.recentReviews)?.length ? (
            <p className="text-xs text-stone-500">No reviews yet. Be the first to rate this dish!</p>
          ) : (
            <ul className="space-y-2">
              {(dish.reviews || dish.recentReviews).map((r) => (
                <li key={r._id} className="space-y-1 rounded-lg border border-stone-200 bg-stone-50 p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-stone-800">{r.customerName || 'Guest'}</span>
                    <span className="font-semibold text-amber-700">{'★'.repeat(r.rating)}</span>
                  </div>
                  {r.comment && <p className="text-stone-700">{r.comment}</p>}
                  {r.reply && (
                    <p className="rounded border-l-2 border-pine bg-white px-2 py-1 text-[11px] text-stone-600">
                      <strong>Owner reply:</strong> {r.reply}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}

          <form onSubmit={handleSubmitReview} className="space-y-2 rounded-xl border border-stone-200 bg-stone-50 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="review-rating" className="text-xs font-semibold text-stone-700">
                Leave a Rating &amp; Review
              </label>
              <select
                id="review-rating"
                value={rating}
                onChange={(e) => setRating(Number(e.target.value))}
                className="rounded border border-stone-300 bg-white px-2.5 py-1 text-xs font-semibold"
              >
                {[5, 4, 3, 2, 1].map((n) => (
                  <option key={n} value={n}>
                    {n} Star{n > 1 ? 's' : ''}
                  </option>
                ))}
              </select>
            </div>
            <textarea
              rows={2}
              maxLength={400}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Share what you liked about this dish…"
              className="input text-xs"
            />
            {error && <p className="text-xs text-red-700">{error}</p>}
            {msg && <p className="text-xs text-emerald-700">{msg}</p>}
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submitting}
                className="rounded-md bg-pine px-3 py-1.5 text-xs font-semibold text-white hover:bg-pine-dark disabled:opacity-50"
              >
                {submitting ? 'Posting…' : 'Post Review'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
