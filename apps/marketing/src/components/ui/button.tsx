import { Link, type LinkProps } from "@tanstack/react-router";
import type { ReactNode } from "react";

interface ButtonProps {
  readonly children: ReactNode;
  /** Leading icon. Omit for a label-only button. */
  readonly icon?: ReactNode;
  readonly to?: LinkProps["to"];
  readonly href?: string;
  readonly variant?: "primary" | "glass";
  readonly className?: string;
}

/**
 * The primary action button: raised blue, 40px, 12px radius. One component so the header and the
 * hero cannot drift; the icon is optional.
 */
export function Button({
  children,
  icon,
  to,
  href,
  variant = "primary",
  className = "",
}: ButtonProps) {
  const classes = `${variant === "glass" ? "btn-glass" : "btn-action"} ${className}`.trim();
  const content = (
    <>
      {icon}
      {children}
    </>
  );

  if (to !== undefined) {
    return (
      <Link to={to} className={classes}>
        {content}
      </Link>
    );
  }

  if (href !== undefined) {
    return (
      <a href={href} className={classes} target="_blank" rel="noreferrer">
        {content}
      </a>
    );
  }

  return (
    <button type="button" className={classes}>
      {content}
    </button>
  );
}
