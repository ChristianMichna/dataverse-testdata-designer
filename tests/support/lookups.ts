import { within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { pick } from "./pick";

/** Opens a lookup of a card as an empty row, unless it is open already (German texts). `panel` is the inspector showing the card (see editCard). */
export async function openLookup(user: UserEvent, panel: HTMLElement, lookup: string) {
    const add = await within(panel).findByRole("combobox", { name: "Verweis hinzufügen" });
    // Required lookups are open from the start.
    if (within(panel).queryByRole("combobox", { name: `Ziel von ${lookup}` }) === null) await pick(user, add, lookup);
}

/** Opens a lookup and binds it to another card by choosing the card, the keyboard path of dragging. */
export async function bindLookup(user: UserEvent, panel: HTMLElement, lookup: string, target: string) {
    await openLookup(user, panel, lookup);
    await pick(user, within(panel).getByRole("combobox", { name: `Ziel von ${lookup}` }), target);
}
