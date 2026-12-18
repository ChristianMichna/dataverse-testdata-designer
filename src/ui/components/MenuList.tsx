import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";

export interface MenuItem {
    id: string;
    label: string;
    /** Small text at the end of the row (a count, a shortcut). */
    detail?: string;
    /** A row that only says something (a summary): readable, not clickable, skipped by the arrows. */
    note?: boolean;
    /** A rule above the row. */
    separated?: boolean;
    onSelect?: () => void;
}

/** Where a menu opens: below or above a button, or at a point (a context menu), both in window coordinates. */
export type MenuAnchor = { kind: "button"; element: HTMLElement; align: "start" | "end" } | { kind: "point"; x: number; y: number };

interface MenuListProps {
    /** The element id of the list, which the opening button names in `aria-controls`. */
    id: string;
    label: string;
    items: MenuItem[];
    anchor: MenuAnchor;
    /** Where the menu is drawn: inside the themed app, since the page itself has no theme. */
    host: Element;
    /** Focus the first command (default) or the last one. */
    focusOn?: "first" | "last";
    /** Closes the menu; `restoreFocus` says the focus goes back to where it came from (Escape, Tab and running a command). */
    onClose: (restoreFocus: boolean) => void;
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
 * The list of a menu (ARIA menu pattern), shared by the menu button and the context menu: the arrows, Home and End move
 * between the commands, Enter or Space run one, Escape closes the menu and Tab closes it too (both hand the focus back, see
 * `onClose`). It is drawn in `host` and placed once from its anchor, so a scrolled or clipped area cannot cut it off. A press
 * outside it and a window that changes size close it.
 */
export function MenuList({ id, label, items, anchor, host, focusOn = "first", onClose }: MenuListProps) {
    const list = useRef<HTMLUListElement>(null);
    const [placement, setPlacement] = useState<Placement | null>(null);

    useLayoutEffect(() => {
        if (!list.current) return;
        const { width, height } = list.current.getBoundingClientRect();
        const clampLeft = (left: number) => Math.max(MARGIN, Math.min(left, window.innerWidth - MARGIN - width));
        if (anchor.kind === "point") {
            const below = anchor.y + height <= window.innerHeight - MARGIN || anchor.y < window.innerHeight / 2;
            setPlacement({
                left: clampLeft(anchor.x),
                ...(below ? { top: anchor.y } : { bottom: window.innerHeight - anchor.y }),
                maxHeight: Math.max(80, below ? window.innerHeight - anchor.y - MARGIN : anchor.y - MARGIN),
            });
            return;
        }
        const rect = anchor.element.getBoundingClientRect();
        const room = { below: window.innerHeight - rect.bottom - MARGIN, above: rect.top - MARGIN };
        // Below the button when the whole menu fits there, else on the side with more room.
        const below = height <= room.below || room.below >= room.above;
        setPlacement({
            left: clampLeft(anchor.align === "end" ? rect.right - width : rect.left),
            ...(below ? { top: rect.bottom + 2 } : { bottom: window.innerHeight - rect.top + 2 }),
            maxHeight: Math.max(80, below ? room.below : room.above),
        });
    }, [anchor]);

    // A menu that is not placed yet is invisible and cannot take the focus; once it is drawn the first (or last) command does.
    const placed = placement !== null;
    useEffect(() => {
        if (!placed) return;
        const all = commandsOf(list.current);
        (focusOn === "last" ? all[all.length - 1] : all[0])?.focus();
    }, [placed, focusOn]);

    // A press on the button that opened the menu does not close it here: the button handles its own click.
    const keepOpenFor = anchor.kind === "button" ? anchor.element : null;
    useEffect(() => {
        const away = (event: Event) => {
            if (event.target instanceof Node && !list.current?.contains(event.target) && !keepOpenFor?.contains(event.target)) onClose(false);
        };
        const resized = () => onClose(false);
        document.addEventListener("pointerdown", away, true);
        window.addEventListener("resize", resized);
        return () => {
            document.removeEventListener("pointerdown", away, true);
            window.removeEventListener("resize", resized);
        };
    }, [keepOpenFor, onClose]);

    const onKeyDown = (event: KeyboardEvent) => {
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
                onClose(true);
                break;
            case "Tab":
                // The focus goes back to where it came from and Tab then moves on from there (the menu is drawn at the end of the app,
                // so closing it with the focus in it would drop the focus onto the page and restart the tab order).
                onClose(true);
                return;
            default:
                return;
        }
        event.preventDefault();
    };

    return createPortal(
        <ul ref={list} id={id} role="menu" aria-label={label} className="menu" style={placement ?? { visibility: "hidden" }} onKeyDown={onKeyDown}>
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
                            onClose(true);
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
    );
}
