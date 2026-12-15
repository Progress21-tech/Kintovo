import type { ReactNode } from "react";

export function PageHeader({ eyebrow, title, description, action }: { eyebrow?: string; title: string; description?: string; action?: ReactNode }) {
  return <div className="page-title-row">
    <div><h1>{title}</h1>{eyebrow && <p className="section-context">{eyebrow}</p>}{description && <p>{description}</p>}</div>
    {action}
  </div>;
}
