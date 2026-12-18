import type { ReactNode } from "react";

import { clsx } from "clsx";

import "./workspace.css";

export type NavigationIconName =
  | "resource"
  | "media"
  | "collection"
  | "data"
  | "world"
  | "devices"
  | "tools"
  | "ai"
  | "settings"
  | "video";

export function NavigationIcon({ name, size = 24 }: { name: NavigationIconName; size?: number }) {
  const src = new URL(`../../assets/brand/pixel/${name}.svg`, import.meta.url).href;

  return (
    <img alt="" className="bk-nav-icon" draggable={false} height={size} src={src} width={size} />
  );
}

export interface PageHeaderProps {
  title: ReactNode;
  titleEnd?: ReactNode;
  eyebrow?: ReactNode;
  icon?: NavigationIconName;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

/** Keep routing, permissions and the heading's actions with the calling page. */
export function PageHeader({
  title,
  titleEnd,
  eyebrow,
  icon,
  description,
  actions,
  className,
}: PageHeaderProps) {
  return (
    <header className={clsx("bk-page-header", className)}>
      <div className="bk-page-identity">
        <div className="bk-page-title-row">
          <h1 className="bk-page-heading">
            {icon && <NavigationIcon name={icon} />}
            <span>{title}</span>
          </h1>
          {titleEnd}
          {eyebrow && <span className="bk-page-eyebrow">{eyebrow}</span>}
        </div>
        {description && <div className="bk-page-description">{description}</div>}
      </div>
      {actions && <div className="bk-page-toolbar">{actions}</div>}
    </header>
  );
}
