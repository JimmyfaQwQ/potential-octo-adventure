import { useEffect } from "react";
import { PRODUCT_NAME } from "./config";

/**
 * The browser tab's title: the page's own name, then the product's.
 *
 * Every page was titled "[Name]", so a screen reader announced the same
 * thing on every page and a student with several tabs open could not tell
 * them apart (interface review, item 4). Each page's name is words it
 * already shows, such as its heading; nothing new is written for the title.
 * The front page is the product itself and keeps the bare name.
 */
export function usePageTitle(page?: string) {
  useEffect(() => {
    document.title = page ? `${page} – ${PRODUCT_NAME}` : PRODUCT_NAME;
  }, [page]);
}
