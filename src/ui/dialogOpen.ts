/** True while a dialog (a native modal or an ARIA dialog) is open: the keys then belong to the dialog, not to the canvas or the layout. */
export function dialogOpen(): boolean {
    return document.querySelector("[role=dialog], dialog[open]") !== null;
}

/** True while a menu (the File menu, the canvas menu, the dock overflow menu) is open: the keys then belong to the menu. */
export function menuOpen(): boolean {
    return document.querySelector("[role=menu]") !== null;
}
