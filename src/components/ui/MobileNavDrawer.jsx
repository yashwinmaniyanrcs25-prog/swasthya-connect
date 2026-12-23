import React, { useEffect } from "react";
import { useLanguage } from "../../i18n/LanguageContext.jsx";

export function MobileMenuButton({ open, onClick }) {
  const { t } = useLanguage();
  return (
    <button
      type="button"
      className={`mobile-menu-toggle ${open ? "is-open" : ""}`}
      onClick={onClick}
      aria-expanded={open}
      aria-label={open ? t("nav.closeMenu") : t("nav.menu")}
      title={open ? t("nav.closeMenu") : t("nav.menu")}
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {open ? (
          <>
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </>
        ) : (
          <>
            <line x1="3" y1="6" x2="21" y2="6" />
            <line x1="3" y1="12" x2="21" y2="12" />
            <line x1="3" y1="18" x2="21" y2="18" />
          </>
        )}
      </svg>
    </button>
  );
}

export default function MobileNavDrawer({
  open,
  onClose,
  title = "Menu",
  items = [],
  footer = null,
}) {
  const { t } = useLanguage();

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="mobile-drawer-backdrop" onClick={onClose} role="presentation">
      <aside
        className="mobile-nav-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mobile-drawer-header">
          <strong>{title}</strong>
          <button
            type="button"
            className="mobile-drawer-close"
            onClick={onClose}
            aria-label={t("nav.closeMenu")}
          >
            ✕
          </button>
        </div>

        <nav className="mobile-drawer-links" aria-label={title}>
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`mobile-drawer-link ${item.active ? "active" : ""}`}
              aria-current={item.active ? "page" : undefined}
              onClick={() => {
                item.onClick?.();
                onClose?.();
              }}
            >
              {item.icon && <span className="mobile-drawer-icon">{item.icon}</span>}
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        {footer && <div className="mobile-drawer-footer">{footer}</div>}
      </aside>
    </div>
  );
}
