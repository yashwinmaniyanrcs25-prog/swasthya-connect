import React from "react";

/**
 * Reusable tactile 3D mechanical keycap button.
 * Variants: "primary" | "secondary" | "danger" | "ghost"
 * Sizes: "sm" | "md" | "lg"
 */
export default function TactileButton({
  variant = "secondary",
  size = "md",
  loading = false,
  disabled = false,
  icon = null,
  className = "",
  type = "button",
  children,
  ...rest
}) {
  const classes = [
    "sc-btn",
    `sc-btn--${variant}`,
    `sc-btn--${size}`,
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <button
      type={type}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading ? "true" : undefined}
      {...rest}
    >
      {loading ? (
        <span className="sc-btn-spinner" aria-hidden="true" />
      ) : (
        icon && (
          <span className="sc-btn-icon" aria-hidden="true">
            {icon}
          </span>
        )
      )}
      <span>{children}</span>
    </button>
  );
}
