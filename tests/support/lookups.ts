import { within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { pick } from "./pick";

/** Opens a lookup of a card as an empty row (German texts). */
export async function openLookup(user: UserEvent, card: HTMLElement, lookup: string) {
    await pick(user, await within(card).findByRole("combobox", { name: "Verweis hinzufügen" }), lookup);
}

/** Opens a lookup and binds it to another card by choosing the card, the keyboard path of dragging. */
export async function bindLookup(user: UserEvent, card: HTMLElement, lookup: string, target: string) {
    await openLookup(user, card, lookup);
    await pick(user, within(card).getByRole("combobox", { name: `Ziel von ${lookup}` }), target);
}
