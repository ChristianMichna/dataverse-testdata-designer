import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { CATALOGS, type Locale } from "../i18n";
import { useMessages } from "../i18n/useMessages";
import type { Appearance } from "../theme/themes";
import { Icon } from "./Icon";

interface SettingsProps {
    locale: Locale;
    onLocale: (locale: Locale) => void;
    appearance: Appearance;
    onAppearance: (appearance: Appearance) => void;
}

const APPEARANCES: readonly Appearance[] = ["auto", "light", "dark"];

/** The settings: language and light/dark. A choice applies at once; the owner of the state saves it. */
export function Settings({ locale, onLocale, appearance, onAppearance }: SettingsProps) {
    const m = useMessages().settings;
    const dialog = useRef<HTMLDialogElement>(null);
    // The content exists only while the dialog is open, so the closed dialog adds no hidden text to the page.
    const [open, setOpen] = useState(false);

    const openDialog = () => {
        flushSync(() => setOpen(true));
        dialog.current?.showModal();
    };

    return (
        <>
            <button type="button" className="btn" onClick={openDialog}>
                <Icon name="settings" size={14} />
                {m.open}
            </button>
            <dialog ref={dialog} className="confirm" aria-labelledby="settings-title" onClose={() => setOpen(false)}>
                {open && (
                    <>
                        <h1 id="settings-title">{m.title}</h1>
                        <fieldset className="settings-group">
                            <legend>{m.language}</legend>
                            {(Object.keys(CATALOGS) as Locale[]).map((code) => (
                                <label key={code}>
                                    <input type="radio" name="language" checked={locale === code} onChange={() => onLocale(code)} />
                                    {CATALOGS[code].languageName}
                                </label>
                            ))}
                        </fieldset>
                        <fieldset className="settings-group">
                            <legend>{m.appearance}</legend>
                            {APPEARANCES.map((choice) => (
                                <label key={choice}>
                                    <input type="radio" name="appearance" checked={appearance === choice} onChange={() => onAppearance(choice)} />
                                    {m[choice]}
                                </label>
                            ))}
                        </fieldset>
                        <div className="confirm-actions">
                            <button type="button" className="btn primary" onClick={() => dialog.current?.close()}>
                                {m.close}
                            </button>
                        </div>
                    </>
                )}
            </dialog>
        </>
    );
}
