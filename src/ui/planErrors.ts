import type { PlanError } from "../core/plan";

/** What a refused plan command means for the user. */
export const PLAN_ERROR_TEXT: Record<PlanError, string> = {
    "unknown-node": "Die Karte gibt es nicht mehr.",
    "not-a-lookup": "Diese Spalte ist kein Verweis.",
    "wrong-target": "Dieser Verweis kann nicht auf diese Tabelle zeigen.",
    "self-reference": "Eine Karte kann nicht auf sich selbst verweisen.",
    cycle: "Diese Verbindung würde einen Kreis bilden. Eltern werden vor ihren Kindern angelegt.",
    "no-free-lookup": "Diese Karte hat keinen freien Verweis auf diese Tabelle.",
};
