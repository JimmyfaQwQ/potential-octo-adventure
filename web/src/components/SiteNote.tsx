import type { ReactNode } from "react";
import { PRODUCT_NAME } from "../config";

/**
 * A message in the site's voice (docs/design.md, "五种声音"): accounts,
 * limits, rules and faults are said by the site, labelled "From [Name]", in
 * the interface font, and never by the companion.
 *
 * It is announced to screen readers when it appears. A field it is about
 * points at it by `id` (aria-describedby), so the field reads it out too.
 */
export function SiteNote({ children, id, action }: { children: string; id?: string; action?: ReactNode }) {
  return (
    <div className="site-note" role="status" id={id}>
      <div className="site-note-from">From {PRODUCT_NAME}</div>
      <p className="site-note-text">{children}</p>
      {action && <div className="site-note-action">{action}</div>}
    </div>
  );
}
