import type { ReactNode } from "react";
import type { EnvironmentInfo } from "../../core/ports";
import markUrl from "../brand/mark.svg";
import { useMessages } from "../i18n/useMessages";

/** The mark is a fixed-colour image on an accent tile (DESIGN.md, "Logo"); the tile follows the theme. */
function Logo() {
    return (
        <span className="logo" aria-hidden="true">
            <img src={markUrl} alt="" width={32} height={32} />
        </span>
    );
}

interface TopBarProps {
    environment: EnvironmentInfo | null;
    /** The run action on the right. */
    children: ReactNode;
}

export function TopBar({ environment, children }: TopBarProps) {
    const m = useMessages();
    return (
        <header className="topbar">
            <p className="brand">
                <Logo />
                <span className="brand-name">Testdata Designer</span>
            </p>
            <div className="topbar-end">
                <p className="env">
                    {environment?.stage && <span className="env-stage">{environment.stage}</span>}
                    <span className="env-name">{environment?.name ?? m.notConnected}</span>
                </p>
                {children}
            </div>
        </header>
    );
}
