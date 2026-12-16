import { useRef, type KeyboardEvent, type PointerEvent } from "react";

interface SplitterProps {
    label: string;
    /** Extra classes; the workspace uses one to say which grid column the line sits in. */
    className?: string;
    /** "vertical" is a line between left and right areas, "horizontal" one between top and bottom. */
    orientation: "vertical" | "horizontal";
    /** Where the area it resizes lies: the explorer is "before" the splitter, the dock is "after" it. */
    area: "before" | "after";
    value: number;
    min: number;
    max: number;
    /** Space the neighbouring area must keep, so the splitter cannot push it out of the window. */
    reserve: number;
    onChange: (value: number) => void;
    onReset: () => void;
}

/** Pointer capture keeps the drag going outside the splitter; the browser refuses it for a pointer that is already gone. */
const capture = (action: () => void) => {
    try {
        action();
    } catch {
        // The drag still works while the pointer stays over the splitter.
    }
};

const STEP = 16;
const BIG_STEP = 64;

/**
 * The border between two areas, like VS Code's sash: drag it, use the arrow keys (Shift for big steps,
 * Home and End for the extremes) or double-click to restore the default.
 */
export function Splitter({ label, className, orientation, area, value, min, max, reserve, onChange, onReset }: SplitterProps) {
    const ref = useRef<HTMLDivElement>(null);
    const drag = useRef<{ pointer: number; from: number; start: number; limit: number } | null>(null);
    const vertical = orientation === "vertical";
    // Growing the area moves the border away from it: right for an area on the left, up for one below.
    const direction = area === "before" ? 1 : -1;

    /** The largest size that still leaves `reserve` for the neighbour; unknown (no layout) means the plain maximum. */
    const limit = () => {
        const parent = ref.current?.parentElement;
        const total = parent ? (vertical ? parent.clientWidth : parent.clientHeight) : 0;
        return total > 0 ? Math.max(min, Math.min(max, total - reserve)) : max;
    };
    /** What the user sees: after the window shrank, the CSS shows less than the stored size. */
    const shown = () => Math.min(value, limit());
    const move = (to: number) => onChange(Math.min(limit(), Math.max(min, to)));

    const onKeyDown = (e: KeyboardEvent) => {
        const step = e.shiftKey ? BIG_STEP : STEP;
        // Growing the area moves the border away from it: right for an area on the left, up for one below.
        const [toStart, toEnd] = vertical ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
        const [growKey, shrinkKey] = area === "before" ? [toEnd, toStart] : [toStart, toEnd];
        if (e.key === growKey) move(shown() + step);
        else if (e.key === shrinkKey) move(shown() - step);
        else if (e.key === "Home") move(min);
        else if (e.key === "End") onChange(max);
        else return;
        e.preventDefault();
    };

    const onPointerDown = (e: PointerEvent) => {
        if (e.button !== 0) return;
        drag.current = { pointer: e.pointerId, from: vertical ? e.clientX : e.clientY, start: shown(), limit: limit() };
        capture(() => e.currentTarget.setPointerCapture(e.pointerId));
        e.preventDefault();
    };

    const onPointerMove = (e: PointerEvent) => {
        const d = drag.current;
        if (!d || d.pointer !== e.pointerId) return;
        const delta = ((vertical ? e.clientX : e.clientY) - d.from) * direction;
        onChange(Math.min(d.limit, Math.max(min, d.start + delta)));
    };

    const onPointerEnd = (e: PointerEvent) => {
        if (drag.current?.pointer !== e.pointerId) return;
        drag.current = null;
        capture(() => e.currentTarget.releasePointerCapture(e.pointerId));
    };

    return (
        <div
            ref={ref}
            role="separator"
            tabIndex={0}
            className={className ? `splitter ${className}` : "splitter"}
            data-orientation={orientation}
            aria-label={label}
            aria-orientation={orientation}
            aria-valuenow={value}
            aria-valuemin={min}
            aria-valuemax={max}
            onKeyDown={onKeyDown}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerEnd}
            onPointerCancel={onPointerEnd}
            onDoubleClick={onReset}
        />
    );
}
