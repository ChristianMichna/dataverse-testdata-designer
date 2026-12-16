import { createContext, useContext, type ReactNode } from "react";
import { CATALOGS, type Locale, type Messages } from "./index";

const MessagesContext = createContext<Messages | null>(null);

export function MessagesProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
    return <MessagesContext value={CATALOGS[locale]}>{children}</MessagesContext>;
}

/** The texts of the language the app was started with. */
export function useMessages(): Messages {
    const messages = useContext(MessagesContext);
    if (!messages) throw new Error("useMessages needs a MessagesProvider above it.");
    return messages;
}
