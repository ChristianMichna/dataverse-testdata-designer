import { within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { pick } from "./pick";

/** Opens a lookup of a card as an empty row, unless it is open already (German texts). */
export async function openLookup(user: UserEvent, card: HTMLElement, lookup: string) {
    const add = await within(card).findByRole("combobox", { name: "Verweis hinzufügen" });
    // Required lookups are open from the start.
    if (within(card).queryByRole("combobox", { name: `Ziel von ${lookup}` }) === null) await pick(user, add, lookup);
}

/** Opens a lookup and binds it to another card by choosing the card, the keyboard path of dragging. */
export async function bindLookup(user: UserEvent, card: HTMLElement, lookup: string, target: string) {
    await openLookup(user, card, lookup);
    await pick(user, within(card).getByRole("combobox", { name: `Ziel von ${lookup}` }), target);
}
