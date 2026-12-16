import { screen } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";

/** Chooses an entry of the tool's own dropdown (the replacement for selectOptions on a native select). */
export async function pick(user: UserEvent, dropdown: HTMLElement, option: string) {
    await user.click(dropdown);
    await user.click(await screen.findByRole("option", { name: option }));
}
