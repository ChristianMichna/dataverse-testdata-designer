import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { CATALOGS, type Locale } from "../i18n";
import { useMessages } from "../i18n/useMessages";
import { DATA_LOCALES } from "../../core/plan";
import { Icon } from "./Icon";
import { Select } from "./Select";

interface SettingsProps {
    locale: Locale;
    onLocale: (locale: Locale) => void;
    /** Whether the dark theme is showing, whatever made it so (the host's mode until the user switches). */
    dark: boolean;
    onDark: (dark: boolean) => void;
    /** The language of the generated values: a setting of the open collection, so it lives with the plan, not in the saved preferences. */
    dataLocale: string;
    onDataLocale: (locale: string) => void;
}

/** The settings: language and a light/dark switch. A choice applies at once; the owner of the state saves it. */
export function Settings({ locale, onLocale, dark, onDark, dataLocale, onDataLocale }: SettingsProps) {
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
                        <div className="settings-group" role="group" aria-labelledby="settings-data-language">
                            <span id="settings-data-language" className="settings-legend">
                                {m.dataLanguage}
                            </span>
                            <Select
                                label={m.dataLanguage}
                                value={dataLocale}
                                options={DATA_LOCALES.map((code) => ({ value: code, label: m.dataLocales[code] }))}
                                onChange={onDataLocale}
                            />
                            <p className="settings-note">{m.dataLanguageNote}</p>
                        </div>
                        <div className="settings-group">
                            <label className="switch-row">
                                <input type="checkbox" role="switch" className="switch" checked={dark} onChange={(event) => onDark(event.target.checked)} />
                                {m.darkMode}
                            </label>
                        </div>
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
