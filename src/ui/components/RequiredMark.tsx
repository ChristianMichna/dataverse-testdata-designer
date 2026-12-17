/**
 * The mark after the name of a required lookup: an asterisk with the word for the tooltip and screen readers, so
 * "required" is never told by colour alone.
 */
export function RequiredMark({ label }: { label: string }) {
    return (
        <span className="required-mark" title={label}>
            <span aria-hidden="true">*</span>
            <span className="visually-hidden">{label}</span>
        </span>
    );
}
