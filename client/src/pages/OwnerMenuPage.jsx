import { useCallback, useEffect, useState } from 'react';
import { menuApi } from '../api/menuApi';
import DishCard from '../components/DishCard';
import DishFormModal from '../components/DishFormModal';

// Owner screen: manage categories and dishes of ONE restaurant.
// Props: restaurantId  (later: take it from the logged-in owner's restaurant)
export default function OwnerMenuPage({ restaurantId }) {
  const [menu, setMenu] = useState(null);            // { restaurant, categories: [{..., dishes: []}] }
  const [newCategory, setNewCategory] = useState('');
  const [modal, setModal] = useState(null);          // null = closed, or { dish, categoryId }
  const [notice, setNotice] = useState(null);        // { type: 'ok' | 'error', text }

  const load = useCallback(async () => {
    try {
      setMenu(await menuApi.getOwnerMenu(restaurantId));
    } catch (err) {
      setMenu(null);
      setNotice({ type: 'error', text: err.message });
    }
  }, [restaurantId]);

  useEffect(() => { setNotice(null); load(); }, [load]);

  // Runs an API action, reloads the menu, and shows a message
  const run = async (action, successText) => {
    try {
      await action();
      await load();
      setNotice({ type: 'ok', text: successText });
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    }
  };

  // ---- Category actions ----
  const addCategory = (e) => {
    e.preventDefault();
    if (!newCategory.trim()) return;
    run(() => menuApi.createCategory(restaurantId, { name: newCategory }), 'Category added');
    setNewCategory('');
  };
  const renameCategory = (cat) => {
    const name = window.prompt('New category name', cat.name);
    if (name && name.trim() && name !== cat.name) run(() => menuApi.updateCategory(cat._id, { name }), 'Category renamed');
  };
  const deleteCategory = (cat) => {
    if (window.confirm(`Delete "${cat.name}" and all ${cat.dishes.length} dishes in it?`)) {
      run(() => menuApi.deleteCategory(cat._id), 'Category deleted');
    }
  };

  // ---- Dish actions ----
  const saveDish = async (formData) => {
    if (modal.dish) await menuApi.updateDish(modal.dish._id, formData);
    else await menuApi.createDish(restaurantId, formData);
    setModal(null);
    await load();
    setNotice({ type: 'ok', text: modal.dish ? 'Dish updated' : 'Dish added' });
  };
  const deleteDish = (dish) => {
    if (window.confirm(`Delete "${dish.name}"?`)) run(() => menuApi.deleteDish(dish._id), 'Dish deleted');
  };
  const toggleAvailability = (dish) =>
    run(() => menuApi.setAvailability(dish._id, !dish.isAvailable), dish.isAvailable ? 'Marked unavailable' : 'Marked available');
  const changeSpecial = (dish, type) => run(() => menuApi.setSpecial(dish._id, type), 'Special status updated');

  if (!menu) {
    return notice ? <p role="alert" className="rounded-md bg-red-50 p-3 text-red-700">{notice.text}</p> : <p>Loading menu…</p>;
  }

  return (
    <div>
      <h1 className="font-display text-3xl">{menu.restaurant.name} · Manage menu</h1>

      {notice && (
        <p role={notice.type === 'error' ? 'alert' : 'status'}
           className={`mt-4 rounded-md px-3 py-2 text-sm ${notice.type === 'error' ? 'bg-red-50 text-red-700' : 'bg-pine-soft text-pine'}`}>
          {notice.text}
        </p>
      )}

      <form onSubmit={addCategory} className="mt-6 flex gap-2">
        <input className="input max-w-xs" placeholder="New category, e.g. Starters" value={newCategory}
               onChange={(e) => setNewCategory(e.target.value)} maxLength={60} aria-label="New category name" />
        <button className="btn-primary" type="submit">Add category</button>
      </form>

      {menu.categories.length === 0 && (
        <p className="mt-8 text-stone-600">Your menu is empty. Add a category above, then add dishes to it.</p>
      )}

      {menu.categories.map((cat) => (
        <section key={cat._id} className="mt-8">
          <div className="flex flex-wrap items-center gap-3 border-b border-stone-300 pb-2">
            <h2 className="font-display text-2xl">{cat.name}</h2>
            <span className="text-sm text-stone-500">{cat.dishes.length} dishes</span>
            <div className="ml-auto flex gap-2">
              <button className="btn-primary" onClick={() => setModal({ dish: null, categoryId: cat._id })}>Add dish</button>
              <button className="btn-ghost" onClick={() => renameCategory(cat)}>Rename</button>
              <button className="btn-danger" onClick={() => deleteCategory(cat)}>Delete</button>
            </div>
          </div>

          {cat.dishes.length === 0 ? (
            <p className="mt-3 text-sm text-stone-500">No dishes in this category yet.</p>
          ) : (
            <div className="mt-4 grid gap-3 lg:grid-cols-2">
              {cat.dishes.map((dish) => (
                <DishCard key={dish._id} dish={dish} mode="owner"
                  onEdit={(d) => setModal({ dish: d })} onDelete={deleteDish}
                  onToggle={toggleAvailability} onSpecial={changeSpecial} />
              ))}
            </div>
          )}
        </section>
      ))}

      {modal && (
        <DishFormModal dish={modal.dish} categories={menu.categories} defaultCategoryId={modal.categoryId}
                       onSave={saveDish} onClose={() => setModal(null)} />
      )}
    </div>
  );
}
