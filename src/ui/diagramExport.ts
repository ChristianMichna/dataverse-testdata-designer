import { buildDiagram, statusChoices, toDescription, toMermaid, toSvg, type DiagramPalette, type DiagramWords, type Scenario } from "../core/plan";
import type { TableDetail } from "../core/metadata";
import { cardLabels } from "./cardLabels";
import type { Messages } from "./i18n";

export type DiagramKind = "svg" | "mermaid" | "text";

const EXTENSION: Record<DiagramKind, string> = { svg: "svg", mermaid: "mmd", text: "txt" };

/** The colours of the theme in use, for an SVG that is read outside the tool. */
function themePalette(): DiagramPalette {
    const style = getComputedStyle(document.documentElement);
    const read = (name: string) => style.getPropertyValue(name).trim();
    return { background: read("--bg"), surface: read("--surface"), line: read("--line"), ink: read("--ink"), muted: read("--muted"), accent: read("--accent") };
}

/** The file for a diagram of the plan: the suggested name and the text. */
export function diagramFile(
    kind: DiagramKind,
    plan: { name: string; scenario: Scenario; tables: Readonly<Record<string, TableDetail>> },
    displayName: (table: string) => string,
    m: Messages["planBar"]["diagram"],
): { fileName: string; text: string } {
    const { scenario, tables } = plan;
    const labels = cardLabels(scenario, displayName);
    const diagram = buildDiagram(scenario, {
        label: (id) => labels[id] ?? id,
        table: displayName,
        column: (nodeId, column) => {
            const table = scenario.nodes.find((n) => n.id === nodeId)?.table;
            return tables[table ?? ""]?.columns.find((c) => c.logicalName === column)?.displayName ?? column;
        },
        status: (node) => {
            const choice =
                node.status && statusChoices(tables[node.table]?.columns ?? []).find((c) => c.state === node.status?.state && c.reason === node.status.reason);
            return choice ? `${choice.stateLabel}: ${choice.reasonLabel}` : null;
        },
        existing: (node) => {
            const column = tables[node.table]?.columns.find((c) => c.logicalName === node.existing?.column);
            return `${column?.displayName ?? node.existing?.column ?? ""} = ${String(node.existing?.value ?? "")}`;
        },
    });
    const words: DiagramWords = {
        records: m.records,
        existingRecord: m.existingRecord,
        forEach: m.forEach,
        spreadAcross: m.spreadAcross,
        linkAll: m.linkAll,
        linkTurn: m.linkTurn,
        linkSentence: m.linkSentence,
        associationSentence: m.associationSentence,
    };
    const text = kind === "svg" ? toSvg(diagram, words, themePalette()) : kind === "mermaid" ? toMermaid(diagram, words) : toDescription(diagram, words);
    return { fileName: `${plan.name.replace(/[\\/:*?"<>|]+/g, "-")}.${EXTENSION[kind]}`, text };
}
