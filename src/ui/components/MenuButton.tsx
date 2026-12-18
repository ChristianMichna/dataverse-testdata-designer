import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { overlayHost } from "../overlayHost";
import { MenuList, type MenuAnchor, type MenuItem } from "./MenuList";

interface MenuButtonProps {
    /** The accessible name of the button, also the name of its menu. */
    label: string;
    items: MenuItem[];
    /** What the button shows; its look comes from `className`. */
    children: ReactNode;
    className?: string;
    title?: string;
    /** Which side of the button the menu lines up with: its right edge ("end") or its left edge ("start"). */
    align?: "start" | "end";
}

interface Opened {
    anchor: MenuAnchor;
    host: Element;
    /** Which command to focus once the menu is drawn: the first one (or last, for the up arrow). */
    focusOn: "first" | "last";
}

/**
 * A button that opens a menu of commands (ARIA menu button pattern): Enter, Space or the down arrow open it and focus the
 * first command, the arrows, Home and End move, Enter or Space run the command, Escape closes it and gives the focus back
 * to the button, Tab closes it too and goes on from the button. The list is `MenuList`, drawn inside the themed app like the
 * dropdown (the page itself has no theme) and placed from the button, so a scrolled or clipped area cannot cut it off.
 */
export function MenuButton({ label, items, children, className = "", title, align = "start" }: MenuButtonProps) {
    const id = useId();
    const button = useRef<HTMLButtonElement>(null);
    const [opened, setOpened] = useState<Opened | null>(null);

    const show = (focusOn: "first" | "last") => {
        if (!button.current) return;
        setOpened({ anchor: { kind: "button", element: button.current, align }, host: overlayHost(button.current), focusOn });
    };
    const close = (restoreFocus: boolean) => {
        setOpened(null);
        if (restoreFocus) button.current?.focus();
    };

    const onButtonKeyDown = (event: KeyboardEvent) => {
        if (event.key === "ArrowDown") show("first");
        else if (event.key === "ArrowUp") show("last");
        else return;
        event.preventDefault();
    };

    return (
        <>
            <button
                ref={button}
                type="button"
                // "nokey": React Flow ignores keys typed into buttons marked like this.
                className={`nokey ${className}`}
                aria-label={label}
                title={title ?? label}
                aria-haspopup="menu"
                aria-expanded={opened !== null}
                aria-controls={opened ? `${id}-menu` : undefined}
                onClick={() => (opened ? close(false) : show("first"))}
                onKeyDown={onButtonKeyDown}
            >
                {children}
            </button>
            {opened && (
                <MenuList id={`${id}-menu`} label={label} items={items} anchor={opened.anchor} host={opened.host} focusOn={opened.focusOn} onClose={close} />
            )}
        </>
    );
}
