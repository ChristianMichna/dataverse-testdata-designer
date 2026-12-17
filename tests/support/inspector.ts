import { screen, within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";

/**
 * The inspector showing the card with this name (German texts): selects the card on the canvas with the keyboard
 * (jsdom has no layout, so React Flow's pointer selection does not work there), then returns the inspector, where
 * a card is edited. Use the card itself (role "group") for what the canvas shows.
 */
export async function editCard(user: UserEvent, name: string): Promise<HTMLElement> {
    const card = await within(screen.getByRole("main", { name: "Plan" })).findByRole("group", { name: `Karte ${name}` });
    const node = card.closest<HTMLElement>("[tabindex]");
    if (node) {
        node.focus();
        await user.keyboard("{Enter}");
    }
    return screen.findByRole("complementary", { name: "Inspector" });
}

/** Puts the keyboard focus back on the card on the canvas (Enter in `editCard` moves it on to the inspector). */
export function focusCard(name: string): void {
    const card = within(screen.getByRole("main", { name: "Plan" })).getByRole("group", { name: `Karte ${name}` });
    card.closest<HTMLElement>("[tabindex]")?.focus();
}
