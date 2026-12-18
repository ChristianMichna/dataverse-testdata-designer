import {
    buildDiagram,
    safeFileName,
    statusChoices,
    toDescription,
    toMermaid,
    toSvg,
    type DiagramPalette,
    type DiagramWords,
    type Scenario,
} from "../core/plan";
import type { TableDetail } from "../core/metadata";
import { cardLabels } from "./cardLabels";
import type { Messages } from "./i18n";

export type DiagramKind = "svg" | "mermaid" | "text";

const EXTENSION: Record<DiagramKind, string> = { svg: "svg", mermaid: "mmd", text: "txt" };

/** What an SVG uses for a colour the theme does not define: the colours of the page it is opened in. */
const FALLBACK: DiagramPalette = { background: "Canvas", surface: "Canvas", line: "GrayText", ink: "CanvasText", muted: "GrayText", accent: "CanvasText" };

/** The colours of the theme in use. The theme is set on the app's element, not on the page, so they are read there. */
function themePalette(): DiagramPalette {
    const style = getComputedStyle(document.querySelector("[data-theme]") ?? document.documentElement);
    const read = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
    return {
        background: read("--bg", FALLBACK.background),
        surface: read("--surface", FALLBACK.surface),
        line: read("--line", FALLBACK.line),
        ink: read("--ink", FALLBACK.ink),
        muted: read("--muted", FALLBACK.muted),
        accent: read("--accent", FALLBACK.accent),
    };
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
    return { fileName: `${safeFileName(plan.name)}.${EXTENSION[kind]}`, text };
}
