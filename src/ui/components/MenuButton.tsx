import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";

interface MenuItem {
    id: string;
    label: string;
    /** Small text at the end of the row (a count). */
    detail?: string;
    /** A row that only says something (a summary): readable, not clickable, skipped by the arrows. */
    note?: boolean;
    /** A rule above the row. */
    separated?: boolean;
    onSelect?: () => void;
}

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

/** Space kept free between the menu and the window edge. */
const MARGIN = 8;

/** The commands of a menu that can be reached with the arrows. */
const commandsOf = (list: HTMLElement | null) => [...(list?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])') ?? [])];

interface Placement {
    left: number;
    top?: number;
    bottom?: number;
    maxHeight: number;
}

/**
 * A button that opens a menu of commands (ARIA menu button pattern): Enter, Space or the down arrow open it and focus the
 * first command, the arrows, Home and End move, Enter or Space run the command, Escape closes it and gives the focus back
 * to the button, Tab closes it too and goes on from the button. It is drawn inside the themed app like the dropdown (the page itself has no theme) and
 * placed from the button, so a scrolled or clipped area cannot cut it off.
 */
export function MenuButton({ label, items, children, className = "", title, align = "start" }: MenuButtonProps) {
    const id = useId();
    const button = useRef<HTMLButtonElement>(null);
    const list = useRef<HTMLUListElement>(null);
    const [open, setOpen] = useState(false);
    const [host, setHost] = useState<Element | null>(null);
    const [placement, setPlacement] = useState<Placement | null>(null);
    /** Which command to focus once the menu is drawn: the first one (or last, for the up arrow). */
    const focusOnOpen = useRef<"first" | "last">("first");

    const show = (which: "first" | "last") => {
        focusOnOpen.current = which;
        setHost(button.current?.closest(".app") ?? document.body);
        setOpen(true);
    };
    const close = (restoreFocus: boolean) => {
        setOpen(false);
        setPlacement(null);
        if (restoreFocus) button.current?.focus();
    };

    useLayoutEffect(() => {
        if (!open || !button.current || !list.current) return;
        const rect = button.current.getBoundingClientRect();
        const { width, height } = list.current.getBoundingClientRect();
        const left = align === "end" ? rect.right - width : rect.left;
        const room = { below: window.innerHeight - rect.bottom - MARGIN, above: rect.top - MARGIN };
        // Below the button when the whole menu fits there, else on the side with more room.
        const below = height <= room.below || room.below >= room.above;
        setPlacement({
            left: Math.max(MARGIN, Math.min(left, window.innerWidth - MARGIN - width)),
            ...(below ? { top: rect.bottom + 2 } : { bottom: window.innerHeight - rect.top + 2 }),
            maxHeight: Math.max(80, below ? room.below : room.above),
        });
    }, [open, align, host]);

    // A menu that is not placed yet is invisible and cannot take the focus; once it is drawn the first (or last) command does.
    const placed = placement !== null;
    useEffect(() => {
        if (!placed) return;
        const all = commandsOf(list.current);
        (focusOnOpen.current === "last" ? all[all.length - 1] : all[0])?.focus();
    }, [placed]);

    // A press outside, or a window that changes size, closes it: the menu is placed once, from where the button was.
    useEffect(() => {
        if (!open) return;
        const away = (event: Event) => {
            if (event.target instanceof Node && !list.current?.contains(event.target) && !button.current?.contains(event.target)) close(false);
        };
        const resized = () => close(false);
        document.addEventListener("pointerdown", away, true);
        window.addEventListener("resize", resized);
        return () => {
            document.removeEventListener("pointerdown", away, true);
            window.removeEventListener("resize", resized);
        };
    }, [open]);

    const onButtonKeyDown = (event: KeyboardEvent) => {
        if (event.key === "ArrowDown") show("first");
        else if (event.key === "ArrowUp") show("last");
        else return;
        event.preventDefault();
    };

    const onMenuKeyDown = (event: KeyboardEvent) => {
        const all = commandsOf(list.current);
        const at = all.indexOf(document.activeElement as HTMLElement);
        switch (event.key) {
            case "ArrowDown":
                all[(at + 1) % all.length]?.focus();
                break;
            case "ArrowUp":
                all[(at - 1 + all.length) % all.length]?.focus();
                break;
            case "Home":
                all[0]?.focus();
                break;
            case "End":
                all[all.length - 1]?.focus();
                break;
            case "Escape":
                // Only the menu closes, not the drawer or dialog the key would otherwise reach.
                event.stopPropagation();
                close(true);
                break;
            case "Tab":
                // The focus goes back to the button and Tab then moves on from there (the menu is drawn at the end of the app,
                // so closing it with the focus in it would drop the focus onto the page and restart the tab order).
                close(true);
                return;
            default:
                return;
        }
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
                aria-expanded={open}
                aria-controls={open ? `${id}-menu` : undefined}
                onClick={() => (open ? close(false) : show("first"))}
                onKeyDown={onButtonKeyDown}
            >
                {children}
            </button>
            {open &&
                host &&
                createPortal(
                    <ul
                        ref={list}
                        id={`${id}-menu`}
                        role="menu"
                        aria-label={label}
                        className="menu"
                        style={placement ?? { visibility: "hidden" }}
                        onKeyDown={onMenuKeyDown}
                    >
                        {items.map((item) => (
                            <li key={item.id} role="none" className={item.separated ? "menu-row separated" : "menu-row"}>
                                <button
                                    type="button"
                                    role="menuitem"
                                    className="menu-item"
                                    tabIndex={-1}
                                    aria-disabled={item.note ? true : undefined}
                                    onClick={() => {
                                        if (item.note) return;
                                        close(true);
                                        item.onSelect?.();
                                    }}
                                >
                                    <span>{item.label}</span>
                                    {item.detail !== undefined && <span className="menu-detail">{item.detail}</span>}
                                </button>
                            </li>
                        ))}
                    </ul>,
                    host,
                )}
        </>
    );
}
