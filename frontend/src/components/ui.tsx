import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from "react";

export type ButtonVariant = "primary" | "secondary" | "quiet" | "danger";
export type ButtonSize = "small" | "medium";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export function Button({
  variant = "primary",
  size = "medium",
  className = "",
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      className={["ds-button", `ds-button--${variant}`, `ds-button--${size}`, className].filter(Boolean).join(" ")}
      type={type}
      {...props}
    />
  );
}

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  padding?: "compact" | "comfortable";
}

export function Card({ padding = "comfortable", className = "", ...props }: CardProps) {
  return (
    <div
      className={["ds-card", `ds-card--${padding}`, className].filter(Boolean).join(" ")}
      {...props}
    />
  );
}

export type BadgeTone = "neutral" | "positive" | "caution" | "negative" | "info";

export function StatusBadge({
  tone = "neutral",
  children,
}: {
  tone?: BadgeTone;
  children: ReactNode;
}) {
  return <span className="ds-badge" data-tone={tone}>{children}</span>;
}

export function MetricCard({
  label,
  value,
  detail,
  tone = "default",
}: {
  label: string;
  value: ReactNode;
  detail?: ReactNode;
  tone?: "default" | "positive" | "negative";
}) {
  return (
    <Card className="ds-metric-card">
      <p className="ds-metric-label">{label}</p>
      <p className="ds-metric-value" data-tone={tone}>{value}</p>
      {detail ? <p className="ds-metric-detail">{detail}</p> : null}
    </Card>
  );
}

export function SectionHeading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="ds-section-heading">
      <div>
        {eyebrow ? <p className="ds-eyebrow">{eyebrow}</p> : null}
        <h2>{title}</h2>
        {description ? <p className="ds-section-description">{description}</p> : null}
      </div>
      {action ? <div className="ds-section-action">{action}</div> : null}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="ds-empty-state" role="status">
      <span className="ds-empty-mark" aria-hidden="true">—</span>
      <h3>{title}</h3>
      <p>{description}</p>
      {action ? <div className="ds-empty-action">{action}</div> : null}
    </div>
  );
}
