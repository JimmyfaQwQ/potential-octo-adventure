import { PRODUCT_NAME } from "../config";

/**
 * A message in the site's voice (docs/design.md, "五种声音"): accounts,
 * limits, rules and faults are said by the site, labelled "From [Name]", in
 * the interface font, and never by the companion.
 *
 * It is announced to screen readers when it appears.
 */
export function SiteNote({ children }: { children: string }) {
  return (
    <div className="site-note" role="status">
      <div className="site-note-from">From {PRODUCT_NAME}</div>
      <p className="site-note-text">{children}</p>
    </div>
  );
}
