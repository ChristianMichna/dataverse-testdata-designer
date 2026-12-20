import { useId } from "react";
import type { PlanStore } from "../../app/planStore";
import { MAX_RECORDS_PER_CARD, multiplierOptions, multipliersOf, planStructure, sharedAncestors, type PlanEdge, type Scenario } from "../../core/plan";
import { useMessages } from "../i18n/useMessages";

/** How many records a picture shows in one box; more are written as "+ n". */
const SHOWN_RECORDS = 6;
/** How many parent boxes a picture shows. */
const SHOWN_PARENTS = 3;

interface LinkModeChoiceProps {
    plan: PlanStore;
    scenario: Scenario;
    edge: PlanEdge;
    /** The canvas names of the card that holds the lookup (the child) and of the card it points to (the parent). */
    child: string;
    parent: string;
    /** Card labels by node id. */
    labels: Record<string, string>;
}

/** The records that go to each of the first parent records: `count` each, or the count shared out in turn. */
function shares(count: number, parents: number, perParent: boolean): number[] {
    return Array.from({ length: Math.min(parents, SHOWN_PARENTS) }, (_, i) =>
        perParent ? count : Math.floor(count / parents) + (i < count % parents ? 1 : 0),
    );
}

function Picture({ shares: boxes, parent, parents, ghost }: { shares: readonly number[]; parent: string; parents: number; ghost: boolean }) {
    const m = useMessages().inspector.link;
    return (
        <span className="mode-picture" aria-hidden="true">
            {boxes.map((records, i) => (
                <span key={i} className="mode-parent">
                    <span className="mode-parent-name">{m.pictureParent(parent, i + 1)}</span>
                    {Array.from({ length: Math.min(records, SHOWN_RECORDS) }, (_, k) => (
                        <span key={k} className={ghost ? "mode-record ghost" : "mode-record"} />
                    ))}
                    {records > SHOWN_RECORDS && <span className="mode-rest">+{records - SHOWN_RECORDS}</span>}
                </span>
            ))}
            {parents > boxes.length && <span className="mode-rest">+{parents - boxes.length}</span>}
        </span>
    );
}

/**
 * The choice on a lookup link between "every parent record gets the card's count" (for each) and "the count is shared out
 * over the parent records" (spread), each with a picture and in plain words, and what the whole plan creates with it.
 * The counts and pictures only say what is true: with other "for each" lookups on the card the count is per combination,
 * and with a scale factor the total of a spread card is a multiple of the count, so the words and pictures fall back to
 * what holds regardless (the result line always shows the real total).
 */
export function LinkModeChoice({ plan, scenario, edge, child, parent, labels }: LinkModeChoiceProps) {
    const m = useMessages().inspector.link;
    const name = useId();
    const node = scenario.nodes.find((n) => n.id === edge.from);
    const option = multiplierOptions(scenario, edge.from).find((o) => o.edge.id === edge.id);
    if (!node || !option) return null;
    const structure = planStructure(scenario);
    const parents = structure.totals.get(edge.to) ?? 1;
    const total = structure.totals.get(edge.from) ?? 0;
    const truncated = structure.truncated.has(edge.from);
    const chosen = multipliersOf(scenario, edge.from).map((e) => e.column);
    const combined = chosen.some((c) => c !== edge.column);
    // Parents that descend from the same card only make the combinations that agree there; the choice says so.
    const shared = chosen.length > 1 ? sharedAncestors(scenario, edge.from) : [];
    const countsAsShown = !combined && (scenario.scale ?? 1) === 1;
    const choices = [
        {
            id: `${name}-each`,
            each: true,
            title: m.eachTitle(parent, node.count, child),
            detail: combined ? m.eachDetailCombined(parent, node.count, child) : m.eachDetail(parent, node.count, child, parents),
            boxes: combined ? null : shares(node.count, parents, true),
        },
        {
            id: `${name}-spread`,
            each: false,
            title: countsAsShown ? m.spreadTitle(node.count, child) : m.spreadTitleOpen(child),
            detail: m.spreadDetail(parent, parents),
            boxes: countsAsShown ? shares(node.count, parents, false) : null,
        },
    ];
    return (
        <fieldset className="mode-choice">
            <legend>{m.question(child, parent)}</legend>
            {choices.map((c) => (
                <label key={c.id} className={option.checked === c.each ? "mode-option on" : "mode-option"}>
                    <input
                        type="radio"
                        name={name}
                        checked={option.checked === c.each}
                        aria-labelledby={`${c.id}-title`}
                        aria-describedby={`${c.id}-detail`}
                        onChange={() => {
                            if (c.each !== option.checked)
                                plan.getState().setMultipliers(
                                    edge.from,
                                    c.each ? [...chosen, edge.column] : chosen.filter((column) => column !== edge.column),
                                );
                        }}
                    />
                    <span className="mode-text">
                        <span id={`${c.id}-title`} className="mode-title">
                            {c.title}
                        </span>
                        <small id={`${c.id}-detail`}>{c.detail}</small>
                        {c.boxes && <Picture shares={c.boxes} parent={parent} parents={parents} ghost={!c.each} />}
                    </span>
                </label>
            ))}
            <p className="mode-result" role="status">
                <span>{m.creates}</span> <span className="mode-total">{truncated ? m.moreThan(MAX_RECORDS_PER_CARD) : m.recordCount(total)}</span>
            </p>
            {shared.length > 0 && (
                <p className="inspector-hint">{m.sharedAncestor(shared.map((id) => labels[id] ?? scenario.nodes.find((n) => n.id === id)?.table ?? ""))}</p>
            )}
        </fieldset>
    );
}
