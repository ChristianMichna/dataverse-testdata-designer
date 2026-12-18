/**
 * Where a list that opens from `anchor` (a dropdown, a menu) is drawn. Normally inside the themed app (the page itself has no
 * theme). Under an open modal dialog it is the dialog itself: a modal dialog is drawn in the browser's top layer, above everything
 * else, so a list drawn elsewhere would open behind it, unseen (and the dialog makes the rest of the page inert besides).
 */
export function overlayHost(anchor: Element | null | undefined): Element {
    return anchor?.closest("dialog[open]") ?? anchor?.closest(".app") ?? document.body;
}
