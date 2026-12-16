import { useEffect, useRef, useState, type InputHTMLAttributes } from "react";

interface DraftInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "onBlur" | "onKeyDown"> {
    /** Called when the input loses the focus, after a commit. */
    onLeave?: () => void;
    /**
     * Commits an unfinished draft when the input leaves the page without losing the focus first (React fires no blur
     * then), as a row of a long list does when it is scrolled out of the window. Not for inputs that are removed
     * together with what they edit.
     */
    commitOnUnmount?: boolean;
    /** What the plan holds now. */
    value: string;
    /** Called on blur or Enter when the text differs from `value`. */
    onCommit: (text: string) => void;
}

/**
 * An input that edits a draft and commits on blur or Enter, so typing "12" never passes through 1.
 * After a commit it always shows what the plan holds, so a refused or corrected value cannot linger.
 */
export function DraftInput({ value, onCommit, onLeave, commitOnUnmount = false, ...rest }: DraftInputProps) {
    const [draft, setDraft] = useState(value);
    const [shown, setShown] = useState(value);
    if (shown !== value) {
        setShown(value);
        setDraft(value);
    }
    const latest = useRef({ draft, value, onCommit });
    useEffect(() => {
        latest.current = { draft, value, onCommit };
    });
    useEffect(
        () => () => {
            const { draft: unfinished, value: current, onCommit: commit } = latest.current;
            if (commitOnUnmount && unfinished !== current) commit(unfinished);
        },
        [commitOnUnmount],
    );
    return (
        <input
            {...rest}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => {
                if (draft !== value) onCommit(draft);
                // A changed value arrives as a new `value` and replaces this on the next render.
                setDraft(value);
                onLeave?.();
            }}
            onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
            }}
        />
    );
}
