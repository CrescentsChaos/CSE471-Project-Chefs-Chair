import { CURRENCY, SPECIAL_OPTIONS } from '../constants';
import ReviewButton from '../reviews/ReviewButton';

const SPECIAL_LABEL = { daily: "Today's special", seasonal: 'Seasonal special' };

// One dish. Used by BOTH pages:
//   mode="customer" -> read only, plus an "Add to order" button when onAddToCart is passed
//   mode="owner"    -> shows edit / delete / availability / special controls
export default function DishCard({ dish, mode = 'customer', onEdit, onDelete, onToggle, onSpecial, onAddToCart }) {
  const isOwner = mode === 'owner';

  return (
    <article className={`flex gap-4 rounded-lg border border-stone-200 bg-white p-3 ${!dish.isAvailable ? 'opacity-70' : ''}`}>
      {dish.image ? (
        <img src={dish.image} alt={dish.name} className="h-24 w-24 flex-none rounded-md object-cover" />
      ) : (
        <div className="flex h-24 w-24 flex-none items-center justify-center rounded-md bg-pine-soft font-display text-3xl text-pine">
          {dish.name.charAt(0)}
        </div>
      )}

      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <h3 className="font-display text-lg leading-tight">{dish.name}</h3>
          <span className="flex-none font-medium text-pine">{CURRENCY}{dish.price}</span>
        </div>

        <div className="mt-1 flex flex-wrap gap-1.5">
          {dish.specialType !== 'none' && (
            <span className="rounded bg-saffron-soft px-2 py-0.5 text-xs font-medium text-saffron">{SPECIAL_LABEL[dish.specialType]}</span>
          )}
          {isOwner && !dish.isAvailable && (
            <span className="rounded bg-stone-200 px-2 py-0.5 text-xs font-medium text-stone-600">Unavailable</span>
          )}
          {dish.dietaryTags.map((tag) => (
            <span key={tag} className="rounded bg-pine-soft px-2 py-0.5 text-xs text-pine">{tag}</span>
          ))}
        </div>

        {dish.description && <p className="mt-2 text-sm text-stone-600">{dish.description}</p>}

        <ReviewButton restaurantId={dish.restaurant} dishId={dish._id} owner={isOwner} />

        {isOwner && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button className="btn-ghost" onClick={() => onEdit(dish)}>Edit</button>
            <button className="btn-ghost" onClick={() => onToggle(dish)}>
              {dish.isAvailable ? 'Mark unavailable' : 'Mark available'}
            </button>
            <select
              aria-label={`Special status for ${dish.name}`}
              className="rounded-md border border-stone-300 bg-white px-2 py-1.5 text-sm"
              value={dish.specialType}
              onChange={(e) => onSpecial(dish, e.target.value)}
            >
              {SPECIAL_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            <button
              type="button"
              onClick={() => onSpecial(dish, dish.specialType === 'none' ? 'daily' : 'none')}
              className={`rounded-md border px-2.5 py-1.5 text-xs font-semibold transition ${
                dish.specialType === 'none'
                  ? 'border-saffron bg-saffron-soft text-saffron hover:bg-amber-100'
                  : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-100'
              }`}
            >
              {dish.specialType === 'none' ? 'Mark as Special' : 'Unmark Special'}
            </button>
            <button className="btn-danger" onClick={() => onDelete(dish)}>Delete</button>
          </div>
        )}

        {!isOwner && onAddToCart && (
          <button className="btn-primary mt-3" onClick={() => onAddToCart(dish)}>Add to order</button>
        )}
      </div>
    </article>
  );
}
