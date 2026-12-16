import type { ReactNode } from "react";
import type { EnvironmentInfo } from "../../core/ports";
import { useMessages } from "../i18n/useMessages";

function Logo() {
    return (
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 22 22" className="logo">
            <rect x="1" y="12" width="9" height="9" className="logo-solid" />
            <rect x="12" y="12" width="9" height="9" className="logo-outline" />
            <rect x="6.5" y="1" width="9" height="9" className="logo-accent" />
        </svg>
    );
}

interface TopBarProps {
    environment: EnvironmentInfo | null;
    collectionName: string;
    /** The run action on the right. */
    children: ReactNode;
}

export function TopBar({ environment, collectionName, children }: TopBarProps) {
    const m = useMessages();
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
                    <span className="env-name">{environment?.name ?? m.notConnected}</span>
                </p>
                {children}
            </div>
        </header>
    );
}
