import { useCallback, useEffect, useState } from 'react';
import { CURRENCY } from '../constants';
import { fetchHypeBoard, toggleFavorite } from '../api/reservationApi';
import { CART_EVENT, loadCart, saveCart, upsertCartItem } from '../utils/cartStorage';
import DishDetailsModal from '../components/DishDetailsModal.jsx';

const SPECIAL_LABEL = { daily: "Today's Special", seasonal: 'Seasonal Special' };

export default function HypeBoardPage({ onOpenRestaurantMenu }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [cart, setCart] = useState(() => loadCart());
  const [selectedDish, setSelectedDish] = useState(null);
  const [expandedReviews, setExpandedReviews] = useState({});
  const [pendingSwitchDish, setPendingSwitchDish] = useState(null);

  const load = useCallback(async () => {
    try {
      const hype = await fetchHypeBoard();
      setData(hype);
      if (selectedDish) {
        const refreshed =
          hype.trendingDishes.find((d) => String(d._id) === String(selectedDish._id)) ||
          hype.specials.find((d) => String(d._id) === String(selectedDish._id)) ||
          hype.suggestions?.recommendedDishes?.find((d) => String(d._id) === String(selectedDish._id));
        if (refreshed) setSelectedDish(refreshed);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [selectedDish]);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const syncCart = (e) => setCart(e.detail || loadCart());
    window.addEventListener(CART_EVENT, syncCart);
    return () => window.removeEventListener(CART_EVENT, syncCart);
  }, []);

  const addDishToCart = (dish) => {
    const restId = dish.restaurant?._id;
    const restName = dish.restaurant?.name || '';
    const hasOtherRestaurantItems =
      cart.items.length > 0 && cart.restaurantId && String(cart.restaurantId) !== String(restId);

    if (hasOtherRestaurantItems) {
      setPendingSwitchDish(dish);
      return;
    }

    const updated = upsertCartItem(cart, {
      restaurantId: restId,
      restaurantName: restName,
      dish: {
        _id: dish._id,
        name: dish.name,
        price: dish.price,
        image: dish.image,
      },
      delta: 1,
    });
    setCart(updated);
    setNotice(`Added "${dish.name}" from ${restName} to your cart.`);
    setTimeout(() => setNotice(''), 3000);
  };

  const confirmReplaceCart = () => {
    if (!pendingSwitchDish) return;
    const restId = pendingSwitchDish.restaurant?._id;
    const restName = pendingSwitchDish.restaurant?.name || '';
    const updated = saveCart({
      restaurantId: restId,
      restaurantName: restName,
      items: [
        {
          dish: {
            _id: pendingSwitchDish._id,
            name: pendingSwitchDish.name,
            price: pendingSwitchDish.price,
            image: pendingSwitchDish.image,
          },
          quantity: 1,
          specialInstructions: '',
        },
      ],
    });
    setCart(updated);
    setNotice(`Started a fresh cart with "${pendingSwitchDish.name}" from ${restName}.`);
    setPendingSwitchDish(null);
  };

  const handleFavorite = async (kind, id) => {
    try {
      await toggleFavorite(
        kind === 'dish' ? { kind: 'dish', dishId: id } : { kind: 'restaurant', restaurantId: id }
      );
      await load();
    } catch (err) {
      setError(err.message);
    }
  };

  if (loading) return <p className="text-sm text-stone-500">Loading Hype Board…</p>;
  if (error) return <p role="alert" className="rounded-md bg-red-50 p-3 text-red-700">{error}</p>;

  const favDishSet = new Set(data?.favorites?.dishIds || []);
  const favRestSet = new Set(data?.favorites?.restaurantIds || []);

  const renderDishCard = (dish, { rankBadge = null, subtitleBadge = null, highlightSpecial = false } = {}) => {
    const isFav = favDishSet.has(String(dish._id));
    const dishReviews = dish.reviews || dish.recentReviews || [];
    const ratingValue = dish.averageRating ?? dish.avgRating ?? 0;
    const showReviews = Boolean(expandedReviews[dish._id]);

    return (
      <article
        key={`${dish._id}-${rankBadge || subtitleBadge || 'card'}`}
        className={`flex flex-col justify-between gap-3 rounded-xl border bg-white p-4 shadow-sm transition hover:shadow-md ${
          highlightSpecial ? 'border-amber-300 bg-amber-50/20' : 'border-stone-200'
        }`}
      >
        <div className="space-y-2.5">
          <div className="flex items-start gap-3">
            {dish.image ? (
              <img src={dish.image} alt={dish.name} className="h-20 w-20 flex-none rounded-lg object-cover" />
            ) : (
              <div className="flex h-20 w-20 flex-none items-center justify-center rounded-lg bg-pine-soft font-display text-2xl text-pine">
                {dish.name.charAt(0)}
              </div>
            )}

            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {rankBadge && (
                    <span className="rounded-md bg-stone-900 px-2 py-0.5 text-xs font-bold text-white">
                      #{rankBadge}
                    </span>
                  )}
                  <h3 className="font-display text-lg leading-tight text-stone-900">{dish.name}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => handleFavorite('dish', dish._id)}
                  title={isFav ? 'Remove favorite' : 'Save to favorites'}
                  className={`text-lg leading-none ${isFav ? 'text-rose-600' : 'text-stone-400 hover:text-rose-500'}`}
                >
                  {isFav ? '♥' : '♡'}
                </button>
              </div>

              <button
                type="button"
                onClick={() => onOpenRestaurantMenu && onOpenRestaurantMenu(dish.restaurant?._id)}
                className="mt-0.5 text-xs font-medium text-stone-600 underline decoration-stone-300 hover:text-pine"
              >
                {dish.restaurant?.name}
              </button>

              <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                <span className="rounded bg-pine-soft px-2 py-0.5 font-semibold text-pine">
                  {CURRENCY}
                  {dish.price}
                </span>
                <span className="rounded bg-stone-100 px-2 py-0.5 font-semibold text-stone-700">
                  {dish.totalOrders || 0} ordered
                </span>
                <span className="rounded bg-amber-50 px-2 py-0.5 font-semibold text-amber-800">
                  ★ {ratingValue ? ratingValue.toFixed(1) : 'New'} ({dish.reviewCount || 0})
                </span>
                {dish.isSpecial && (
                  <span className="rounded bg-saffron-soft px-2 py-0.5 font-semibold text-saffron">
                    {SPECIAL_LABEL[dish.specialType] || 'Special'}
                  </span>
                )}
                {subtitleBadge && (
                  <span className="rounded bg-indigo-50 px-2 py-0.5 font-medium text-indigo-800">
                    {subtitleBadge}
                  </span>
                )}
              </div>
            </div>
          </div>

          {dishReviews.length > 0 && (
            <div className="rounded-lg bg-stone-50 p-2.5 text-xs text-stone-600">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-stone-700">
                  Latest review ({'★'.repeat(dishReviews[0].rating)})
                </span>
                {dishReviews.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedReviews((prev) => ({ ...prev, [dish._id]: !prev[dish._id] }))
                    }
                    className="font-semibold text-pine hover:underline"
                  >
                    {showReviews ? 'Hide' : `See all (${dishReviews.length})`}
                  </button>
                )}
              </div>
              <p className="mt-1 italic">
                &ldquo;{dishReviews[0].comment || 'Rated highly!'}&rdquo; —{' '}
                {dishReviews[0].customerName}
              </p>
              {dishReviews[0].reply && (
                <p className="mt-1 rounded border-l-2 border-pine bg-white px-2 py-1 text-[11px] text-stone-700">
                  <strong>Owner reply:</strong> {dishReviews[0].reply}
                </p>
              )}
              {showReviews &&
                dishReviews.slice(1).map((rev) => (
                  <div key={rev._id} className="mt-1.5 border-t border-stone-200 pt-1">
                    <p className="italic">
                      {'★'.repeat(rev.rating)} &ldquo;{rev.comment || 'Great dish!'}&rdquo; —{' '}
                      {rev.customerName}
                    </p>
                    {rev.reply && (
                      <p className="mt-0.5 rounded border-l-2 border-pine bg-white px-2 py-1 text-[11px] text-stone-700">
                        <strong>Owner reply:</strong> {rev.reply}
                      </p>
                    )}
                  </div>
                ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            onClick={() => addDishToCart(dish)}
            className="flex-1 rounded-lg bg-pine px-3 py-1.5 text-xs font-semibold text-white hover:bg-pine-dark"
          >
            Add to Cart
          </button>
          <button
            type="button"
            onClick={() => setSelectedDish(dish)}
            className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
          >
            View Details
          </button>
        </div>
      </article>
    );
  };

  return (
    <div className="mx-auto max-w-6xl space-y-10 text-stone-900">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl text-stone-900">Chef&apos;s Chair Hype Board</h1>
          <p className="mt-1 text-sm text-stone-600">
            Live dishes ranked by orders across every partner kitchen, today&apos;s specials, and picks tailored for you.
          </p>
        </div>
      </div>

      {notice && (
        <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-900">
          {notice}
        </p>
      )}

      {/* 1. Trending Across Chef's Chair */}
      <section className="space-y-4">
        <div className="flex items-center justify-between border-b border-stone-200 pb-2">
          <h2 className="font-display text-2xl">Trending Across Chef&apos;s Chair</h2>
          <span className="text-xs font-semibold text-stone-500">Sorted by total orders</span>
        </div>
        {!data?.trendingDishes?.length ? (
          <p className="rounded-xl border border-dashed border-stone-300 bg-white p-8 text-center text-sm text-stone-600">
            No dishes available yet across partner restaurants.
          </p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {data.trendingDishes.map((dish) => renderDishCard(dish, { rankBadge: dish.rank }))}
          </div>
        )}
      </section>

      {/* 2. Restaurant Specials */}
      <section className="space-y-4">
        <div className="flex items-center justify-between border-b border-stone-200 pb-2">
          <h2 className="font-display text-2xl">Restaurant Specials</h2>
          <span className="text-xs font-semibold text-stone-500">
            Daily &amp; seasonal chef features
          </span>
        </div>
        {!data?.specials?.length ? (
          <p className="rounded-xl border border-dashed border-stone-300 bg-white p-8 text-center text-sm text-stone-600">
            No restaurant specials active right now.
          </p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {data.specials.map((dish) => renderDishCard(dish, { highlightSpecial: true }))}
          </div>
        )}
      </section>

      {/* 3. Suggested For You */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 pb-2">
          <h2 className="font-display text-2xl">Suggested For You</h2>
          <span className="text-xs font-medium text-stone-500">{data?.suggestions?.basis}</span>
        </div>

        {data?.suggestions?.recommendedRestaurants?.length > 0 && (
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-500">
              Recommended Kitchens
            </h3>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {data.suggestions.recommendedRestaurants.map((r) => {
                const isFav = favRestSet.has(String(r._id));
                return (
                  <div
                    key={r._id}
                    className="flex flex-col justify-between gap-3 rounded-xl border border-stone-200 bg-white p-4 shadow-sm"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="font-display text-base font-semibold text-stone-900">{r.name}</h4>
                        <button
                          type="button"
                          onClick={() => handleFavorite('restaurant', r._id)}
                          className={`text-base ${isFav ? 'text-rose-600' : 'text-stone-400 hover:text-rose-500'}`}
                        >
                          {isFav ? '♥' : '♡'}
                        </button>
                      </div>
                      <p className="text-xs text-stone-500">
                        {r.location}
                        {r.cuisineType ? ` · ${r.cuisineType}` : ''}
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="rounded bg-amber-50 px-2 py-0.5 font-semibold text-amber-800">
                          ★ {(r.averageRating ?? r.avgRating) ? (r.averageRating ?? r.avgRating).toFixed(1) : 'New'} ({r.reviewCount || 0})
                        </span>
                        <span className="rounded bg-stone-100 px-2 py-0.5 text-stone-700">
                          {r.totalOrders || 0} orders
                        </span>
                      </div>
                      {(r.reviews || [])[0] && (
                        <div className="mt-2 rounded bg-stone-50 p-2 text-[11px] text-stone-600">
                          <p className="italic">
                            {'★'.repeat((r.reviews || [])[0].rating)} &ldquo;
                            {(r.reviews || [])[0].comment || 'Great food!'}&rdquo; —{' '}
                            {(r.reviews || [])[0].customerName}
                          </p>
                          {(r.reviews || [])[0].reply && (
                            <p className="mt-1 border-l-2 border-pine pl-1.5 text-stone-700">
                              <strong>Owner:</strong> {(r.reviews || [])[0].reply}
                            </p>
                          )}
                        </div>
                      )}
                      <p className="mt-1.5 text-xs font-medium text-indigo-800">{r.reason}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenRestaurantMenu && onOpenRestaurantMenu(r._id)}
                      className="rounded-md border border-pine bg-white px-3 py-1.5 text-xs font-semibold text-pine hover:bg-pine-soft"
                    >
                      Browse Menu →
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {data?.suggestions?.recommendedDishes?.length > 0 && (
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-500">
              Recommended Dishes
            </h3>
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {data.suggestions.recommendedDishes.map((dish) =>
                renderDishCard(dish, { subtitleBadge: dish.reason })
              )}
            </div>
          </div>
        )}
      </section>

      {selectedDish && (
        <DishDetailsModal
          dish={selectedDish}
          isFavorite={favDishSet.has(String(selectedDish._id))}
          onToggleFavorite={(id) => handleFavorite('dish', id)}
          onAddToCart={addDishToCart}
          onOpenMenu={(restId) => onOpenRestaurantMenu && onOpenRestaurantMenu(restId)}
          onReviewed={load}
          onClose={() => setSelectedDish(null)}
        />
      )}

      {pendingSwitchDish && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 text-stone-900 shadow-2xl">
            <h2 className="font-display text-xl">Replace existing cart?</h2>
            <p className="mt-2 text-sm text-stone-600">
              Your cart currently contains dishes from <strong>{cart.restaurantName}</strong>.
              Adding <strong>{pendingSwitchDish.name}</strong> from{' '}
              <strong>{pendingSwitchDish.restaurant?.name}</strong> will clear the previous cart.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingSwitchDish(null)}
                className="rounded-md border border-stone-300 px-3.5 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100"
              >
                Keep existing cart
              </button>
              <button
                type="button"
                onClick={confirmReplaceCart}
                className="rounded-md bg-pine px-4 py-2 text-sm font-semibold text-white hover:bg-pine-dark"
              >
                Start new cart
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
