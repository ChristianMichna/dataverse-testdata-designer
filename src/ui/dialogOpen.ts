/** True while a dialog (a native modal or an ARIA dialog) is open: the keys then belong to the dialog, not to the canvas or the layout. */
export function dialogOpen(): boolean {
    return document.querySelector("[role=dialog], dialog[open]") !== null;
}
