import type { PlanProblem } from "../app/planStore";

/** What a refused plan action means for the user. */
export const PLAN_PROBLEM_TEXT: Record<PlanProblem["code"], string> = {
    "unknown-node": "Die Karte gibt es nicht mehr.",
    "metadata-missing": "Die Metadaten dieser Tabelle sind nicht geladen.",
    "not-a-lookup": "Diese Spalte ist kein Verweis.",
    "wrong-target": "Dieser Verweis kann nicht auf diese Tabelle zeigen.",
    "self-reference": "Eine Karte kann nicht auf sich selbst verweisen.",
    cycle: "Diese Verbindung würde einen Kreis bilden. Eltern werden vor ihren Kindern angelegt.",
    "no-free-lookup": "Diese Karte hat keinen freien Verweis auf diese Tabelle.",
    "not-editable": "Diese Spalte bekommt keinen festen Wert.",
    "invalid-value": "Der Wert passt nicht zu dieser Spalte.",
    "invalid-status": "Dieser Statusgrund gehört nicht zu diesem Status.",
    "invalid-json": "Die Datei ist kein gültiges JSON.",
    "wrong-format": "Die Datei ist keine Testdata-Collection.",
    "unsupported-version": "Diese Collection stammt aus einer neueren Version des Tools.",
    "invalid-content": "Die Collection ist beschädigt und wurde nicht geladen.",
    "save-failed": "Die Datei konnte nicht gespeichert werden.",
    "open-failed": "Die Datei konnte nicht geöffnet werden.",
};
