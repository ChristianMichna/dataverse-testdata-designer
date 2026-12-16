import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";

interface SelectOption {
    value: string;
    label: string;
}

interface SelectProps {
    /** The accessible name of the dropdown, also the name of its list. */
    label: string;
    value: string;
    options: SelectOption[];
    onChange: (value: string) => void;
    /** Classes of the closed dropdown; the callers size and frame it. */
    className?: string;
}

/** Longest pause between two key presses that still count as one search word. */
const TYPE_AHEAD_MS = 700;

interface Placement {
    left: number;
    minWidth: number;
    top?: number;
    bottom?: number;
    maxHeight: number;
}

/**
 * The tool's own dropdown (a "select-only combobox"): the browser's native menu ignores the theme and opens
 * in system colours, so the list is drawn here. The button keeps the focus while the list is open and points
 * at the active option; the list is placed in the themed app (not the bare page) and positioned from the
 * button, so canvas zoom and clipping areas do not distort or cut it.
 */
export function Select({ label, value, options, onChange, className = "" }: SelectProps) {
    const id = useId();
    const button = useRef<HTMLButtonElement>(null);
    const list = useRef<HTMLUListElement>(null);
    const search = useRef({ text: "", at: 0 });
    const [open, setOpen] = useState(false);
    const [active, setActive] = useState(0);
    const [placement, setPlacement] = useState<Placement | null>(null);
    /** Where the list is drawn: inside the themed app, found when it opens. */
    const [host, setHost] = useState<Element | null>(null);
    const selectedIndex = Math.max(
        0,
        options.findIndex((o) => o.value === value),
    );
    const optionId = (index: number) => `${id}-option-${index}`;

    const show = (index: number) => {
        setActive(index);
        setHost(button.current?.closest(".app") ?? document.body);
        setOpen(true);
    };
    const close = () => setOpen(false);
    const choose = (index: number) => {
        const option = options[index];
        close();
        if (option && option.value !== value) onChange(option.value);
    };

    // Below the button when there is room, else above it; as wide as the button at least, as tall as fits.
    useLayoutEffect(() => {
        if (!open || !button.current) return;
        const rect = button.current.getBoundingClientRect();
        const room = { below: window.innerHeight - rect.bottom - 8, above: rect.top - 8 };
        const below = room.below >= Math.min(220, room.above) || room.below >= room.above;
        setPlacement(
            below
                ? { left: rect.left, minWidth: rect.width, top: rect.bottom + 2, maxHeight: Math.min(320, room.below) }
                : { left: rect.left, minWidth: rect.width, bottom: window.innerHeight - rect.top + 2, maxHeight: Math.min(320, room.above) },
        );
    }, [open]);

    useEffect(() => {
        if (!open) return;
        list.current?.querySelector(`[id="${optionId(active)}"]`)?.scrollIntoView({ block: "nearest" });
    });

    // The list is placed once; anything that moves the page under it (zoom, resize, scrolling) closes it instead.
    useEffect(() => {
        if (!open) return;
        const away = (event: Event) => {
            if (event.target instanceof Node && list.current?.contains(event.target)) return;
            close();
        };
        window.addEventListener("resize", away);
        document.addEventListener("wheel", away, { capture: true, passive: true });
        document.addEventListener("scroll", away, true);
        return () => {
            window.removeEventListener("resize", away);
            document.removeEventListener("wheel", away, true);
            document.removeEventListener("scroll", away, true);
        };
    }, [open]);

    const typeAhead = (key: string) => {
        const fresh = Date.now() - search.current.at > TYPE_AHEAD_MS;
        const text = (fresh ? "" : search.current.text) + key.toLowerCase();
        search.current = { text, at: Date.now() };
        // The same letter again steps through the entries that start with it; a longer word narrows the current one.
        const repeated = text.replaceAll(text.slice(0, 1), "") === "";
        const word = repeated ? text.slice(0, 1) : text;
        const from = (open ? active : selectedIndex) + (repeated ? 1 : 0);
        const hit = options.map((_, i) => (from + i) % options.length).find((i) => options[i]?.label.toLowerCase().startsWith(word));
        if (hit !== undefined) show(hit);
    };

    const onKeyDown = (event: KeyboardEvent) => {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        const last = options.length - 1;
        switch (event.key) {
            case "ArrowDown":
                show(open ? Math.min(last, active + 1) : selectedIndex);
                break;
            case "ArrowUp":
                show(open ? Math.max(0, active - 1) : selectedIndex);
                break;
            case "Home":
                show(0);
                break;
            case "End":
                show(last);
                break;
            case "Enter":
            case " ":
                if (open) choose(active);
                else show(selectedIndex);
                break;
            case "Escape":
                if (!open) return;
                // Only the menu closes, not the dialog or selection the key would otherwise reach.
                event.stopPropagation();
                close();
                break;
            case "Tab":
                close();
                return;
            default:
                if (event.key.length !== 1) return;
                typeAhead(event.key);
        }
        event.preventDefault();
    };

    return (
        <>
            <button
                ref={button}
                type="button"
                role="combobox"
                className={`select-trigger ${className}`}
                aria-label={label}
                aria-haspopup="listbox"
                aria-expanded={open}
                aria-controls={open ? `${id}-list` : undefined}
                aria-activedescendant={open ? optionId(active) : undefined}
                onClick={() => (open ? close() : show(selectedIndex))}
                onKeyDown={onKeyDown}
                onBlur={close}
            >
                <span className="select-value">{options[selectedIndex]?.label ?? ""}</span>
                <span className="select-chevron">
                    <Icon name="chevron" size={12} />
                </span>
            </button>
            {open &&
                host &&
                createPortal(
                    <ul
                        ref={list}
                        id={`${id}-list`}
                        role="listbox"
                        aria-label={label}
                        className="select-menu nodrag nowheel"
                        style={placement ?? { visibility: "hidden" }}
                        // Pressing an option must not move the focus off the button, or the blur would close the list first.
                        onMouseDown={(event) => event.preventDefault()}
                    >
                        {options.map((option, index) => (
                            <li
                                key={option.value}
                                id={optionId(index)}
                                role="option"
                                aria-selected={index === selectedIndex}
                                data-active={index === active}
                                className="select-option"
                                onMouseMove={() => index !== active && setActive(index)}
                                onClick={() => choose(index)}
                            >
                                {option.label}
                            </li>
                        ))}
                    </ul>,
                    host,
                )}
        </>
    );
}
