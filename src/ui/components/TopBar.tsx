import type { EnvironmentInfo } from "../../core/ports";
import { Icon } from "./Icon";

function Logo() {
    return (
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 22 22" className="logo">
            <rect x="1" y="12" width="9" height="9" className="logo-solid" />
            <rect x="12" y="12" width="9" height="9" className="logo-outline" />
            <rect x="6.5" y="1" width="9" height="9" className="logo-accent" />
        </svg>
    );
}

export function TopBar({ environment, collectionName }: { environment: EnvironmentInfo | null; collectionName: string }) {
    return (
        <header className="topbar">
            <p className="brand">
                <Logo />
                Testdata Designer
            </p>
            <span className="divider" />
            <p className="crumb">{collectionName}</p>
            <div className="topbar-end">
                <p className="env">
                    {environment?.stage && <span className="env-stage">{environment.stage}</span>}
                    <span className="env-name">{environment?.name ?? "Nicht verbunden"}</span>
                </p>
                <button type="button" className="btn primary" disabled>
                    <Icon name="play" size={12} />
                    Lauf starten
                </button>
            </div>
        </header>
    );
}
