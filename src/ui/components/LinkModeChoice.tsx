import { useId } from "react";
import type { PlanStore } from "../../app/planStore";
import { MAX_RECORDS_PER_CARD, multiplierOptions, multipliersOf, planStructure, type PlanEdge, type Scenario } from "../../core/plan";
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
}

/** The records that go to each of the first parent records: `perParent` each, or the count shared out in turn. */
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
                    <i>{m.pictureParent(parent, i + 1)}</i>
                    {Array.from({ length: Math.min(records, SHOWN_RECORDS) }, (_, k) => (
                        <b key={k} className={ghost ? "mode-record ghost" : "mode-record"} />
                    ))}
                    {records > SHOWN_RECORDS && <u>+{records - SHOWN_RECORDS}</u>}
                </span>
            ))}
            {parents > boxes.length && <span className="mode-more">+{parents - boxes.length}</span>}
        </span>
    );
}

/**
 * The choice on a lookup link between "every parent record gets the card's count" (for each) and "the count is shared out
 * over the parent records" (spread), each with a picture and in plain words, and what the whole plan creates with it.
 */
export function LinkModeChoice({ plan, scenario, edge, child, parent }: LinkModeChoiceProps) {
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
    const choose = (each: boolean) => {
        if (each === option.checked) return;
        plan.getState().setMultipliers(edge.from, each ? [...chosen, edge.column] : chosen.filter((c) => c !== edge.column));
    };
    const choices = [
        {
            each: true,
            title: m.eachTitle(parent, node.count, child),
            detail: m.eachDetail(parent, node.count, child, parents),
            boxes: shares(node.count, parents, true),
        },
        { each: false, title: m.spreadTitle(node.count, child), detail: m.spreadDetail(parent, parents), boxes: shares(node.count, parents, false) },
    ];
    return (
        <fieldset className="mode-choice" role="radiogroup" aria-label={m.question(child, parent)}>
            <legend>{m.question(child, parent)}</legend>
            {choices.map((c) => (
                <label key={String(c.each)} className={option.checked === c.each ? "mode-option on" : "mode-option"}>
                    <input
                        type="radio"
                        name={name}
                        checked={option.checked === c.each}
                        aria-labelledby={`${name}-${c.each ? "each" : "spread"}-title`}
                        aria-describedby={`${name}-${c.each ? "each" : "spread"}-detail`}
                        onChange={() => choose(c.each)}
                    />
                    <span className="mode-text">
                        <b id={`${name}-${c.each ? "each" : "spread"}-title`}>{c.title}</b>
                        <small id={`${name}-${c.each ? "each" : "spread"}-detail`}>{c.detail}</small>
                        <Picture shares={c.boxes} parent={parent} parents={parents} ghost={!c.each} />
                    </span>
                </label>
            ))}
            <p className="mode-result" role="status">
                <span>{m.creates}</span>
                <b>{truncated ? m.moreThan(MAX_RECORDS_PER_CARD) : m.recordCount(total)}</b>
            </p>
        </fieldset>
    );
}
