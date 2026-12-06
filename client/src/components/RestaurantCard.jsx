import { useState } from "react";

export default function RestaurantCard({
  restaurant: r,
  mode = "all",
  onEdit,
  onDelete,
  onViewMenu,
  onManageMenu,
  onReserveTable,
  onManageReservations,
  onManageOrders,
}) {
  const [confirming, setConfirming] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);
  const site = r.website && (r.website.startsWith("http") ? r.website : `https://${r.website}`);
  const showCustomerActions = mode === "all" || mode === "customer";
  const showOwnerActions = mode === "all" || mode === "owner";

  return (
    <article className={`card ${r.isCentral ? 'card-central' : ''}`}>
      <div className="card-head">
        {r.logo && !logoFailed ? (
          <img className="logo" src={r.logo} alt={`${r.name} logo`} onError={() => setLogoFailed(true)} />
        ) : (
          <div className="logo mono" aria-hidden="true">
            {r.name.charAt(0)}
          </div>
        )}
        <div>
          <h2>{r.name}</h2>
          <p className="muted">{r.location}</p>
        </div>
        {!r.isCentral && r.cuisineType && <span className="chip">{r.cuisineType}</span>}
      </div>

      {r.description && <p className="desc">{r.description}</p>}

      <ul className="contact">
        {r.phone && (
          <li>
            <a href={`tel:${r.phone}`}>{r.phone}</a>
          </li>
        )}
        {r.email && (
          <li>
            <a href={`mailto:${r.email}`}>{r.email}</a>
          </li>
        )}
        {site && (
          <li>
            <a href={site} target="_blank" rel="noreferrer">
              {r.website.replace(/^https?:\/\//, "")}
            </a>
          </li>
        )}
      </ul>

      <div className="actions" style={{ flexWrap: "wrap", gap: "8px" }}>
        {confirming ? (
          <>
            <span className="muted">Delete {r.name}?</span>
            <button className="btn danger" onClick={onDelete}>
              Yes, delete
            </button>
            <button className="btn" onClick={() => setConfirming(false)}>
              Keep
            </button>
          </>
        ) : (
          <>
            {showCustomerActions &&
              (r.isCentral ? (
                <button className="btn primary" onClick={() => onReserveTable && onReserveTable(r)}>
                  Reserve a Seat
                </button>
              ) : (
                <button
                  className="btn"
                  style={{ background: "#1f4d3f", color: "#fff" }}
                  onClick={() => onViewMenu && onViewMenu(r)}
                >
                  View Menu &amp; Order
                </button>
              ))}
            {showOwnerActions && (
              <>
                {r.isCentral ? (
                  <button className="btn" onClick={() => onManageReservations && onManageReservations(r)}>
                    Seats, Tables &amp; Waitlist
                  </button>
                ) : (
                  <>
                    <button className="btn" onClick={() => onManageMenu && onManageMenu(r)}>
                      Manage Menu
                    </button>
                    <button className="btn" onClick={() => onManageOrders && onManageOrders(r)}>
                      Orders
                    </button>
                  </>
                )}
                <button className="btn" onClick={onEdit}>
                  Edit
                </button>
                {!r.isCentral && (
                  <button className="btn ghost" onClick={() => setConfirming(true)}>
                    Delete
                  </button>
                )}
              </>
            )}
          </>
        )}
      </div>
    </article>
  );
}
