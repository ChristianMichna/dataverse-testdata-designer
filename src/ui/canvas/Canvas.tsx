import { Background, BackgroundVariant, MarkerType, Panel, ReactFlow, ReactFlowProvider, useReactFlow, type Edge, type NodeChangeset } from "@xyflow/react";
import "@xyflow/react/dist/base.css";
import { useCallback, useMemo, useRef, useState } from "react";
import { useStore } from "zustand";
import type { PlanStore } from "../../app/planStore";
import { multipliersOf, type PlanEdge, type Position } from "../../core/plan";
import { cardLabels } from "../cardLabels";
import { TABLE_DRAG_TYPE } from "../components/Explorer";
import { Icon } from "../components/Icon";
import { UndoNotice } from "../components/UndoNotice";
import { useMessages } from "../i18n/useMessages";
import { focusArea } from "../focusAreas";
import { motionDuration } from "../motion";
import { useCardShortcuts, useDeleteShortcut, useUndoShortcuts } from "./cardShortcuts";
import { orderedSelection } from "./orderedSelection";
import { createStableNodes, sameCardState } from "./stableNodes";
import { TableCard, type TableCardNode } from "./TableCard";
import { useRevealBesideDrawer } from "./useRevealBesideDrawer";
import { useViewFollowsPlan } from "./useViewFollowsPlan";

const nodeTypes = { table: TableCard };

/** The lookup column a connection starts from; null for the card-level port, which takes the first free lookup that fits. */
const lookupColumnOf = (c: { sourceHandle?: string | null }) => (c.sourceHandle && c.sourceHandle !== "out" ? c.sourceHandle : null);

interface CanvasProps {
    store: PlanStore;
    displayName: (table: string) => string;
    /** A card was clicked (without Ctrl, Cmd or Shift): a narrow window opens the inspector's drawer then. */
    onCardOpen?: () => void;
    /** The empty canvas was clicked: a drawer or flyout over the canvas closes. */
    onEmptyClick?: () => void;
    /** Pixels of the canvas's right edge that a drawer covers; the selected card is kept out of them. */
    coveredRight?: number;
}

function Flow({ store, displayName, onCardOpen, onEmptyClick, coveredRight = 0 }: CanvasProps) {
    const messages = useMessages();
    const m = messages.canvas;
    const undoText = messages.undo;
    const card = messages.card;
    const canUndo = useStore(store, (s) => s.past.length > 0);
    const canRedo = useStore(store, (s) => s.future.length > 0);
    const scenario = useStore(store, (s) => s.scenario);
    const selection = useStore(store, (s) => s.selection);
    const tables = useStore(store, (s) => s.tables);
    const revision = useStore(store, (s) => s.revision);
    const { screenToFlowPosition, fitView } = useReactFlow();
    const stage = useRef<HTMLDivElement>(null);
    // Where the mouse is over the canvas (screen coordinates), so Ctrl+V pastes there even after the view was zoomed or panned.
    const mouse = useRef<{ x: number; y: number } | null>(null);
    const mousePosition = useCallback((): Position | null => (mouse.current ? screenToFlowPosition(mouse.current) : null), [screenToFlowPosition]);
    useCardShortcuts(store, mousePosition);
    useUndoShortcuts(store);
    useDeleteShortcut(store);
    useViewFollowsPlan(stage, scenario.nodes, revision);
    const selectedId = useStore(store, (s) => s.selected);
    useRevealBesideDrawer(stage, selectedId, coveredRight);
    const labels = useMemo(() => cardLabels(scenario, displayName), [scenario, displayName]);

    // The plan is the source of truth. React Flow only adds what it measures and the position of a card while
    // it is being dragged; both are kept per card and laid over the plan's nodes.
    const [live, setLive] = useState<Record<string, Partial<TableCardNode>>>({});
    const stableNodes = useMemo(() => createStableNodes<TableCardNode>(), []);
    const nodes = useMemo<TableCardNode[]>(
        () =>
            stableNodes(
                scenario.nodes.map((n) => ({
                    id: n.id,
                    // Must list everything `make` reads; a value missing here would leave the card showing stale data.
                    inputs: [n, selection.includes(n.id), labels, store, live[n.id]],
                    make: () => ({
                        id: n.id,
                        type: "table" as const,
                        position: n.position,
                        selected: selection.includes(n.id),
                        data: { store, label: labels[n.id] ?? n.table, logicalName: n.table, labels },
                        ...live[n.id],
                    }),
                })),
            ),
        [stableNodes, scenario, selection, labels, store, live],
    );
    const onNodesChange = (changes: NodeChangeset<TableCardNode>) => {
        const next = changes.applyTo(nodes);
        // Clicks, Ctrl+click, a dragged box and the keyboard all arrive as selection changes of the cards.
        const picked = next.filter((n) => n.selected).map((n) => n.id);
        const current = store.getState().selection;
        if (picked.length !== current.length || picked.some((id) => !current.includes(id))) store.getState().setSelection(orderedSelection(current, picked));
        // Entries that say the same as before keep their object, so only the cards that changed are redrawn.
        setLive((old) => {
            const entries = next.map((n) => {
                const entry: Partial<TableCardNode> = n.dragging ? { measured: n.measured, dragging: true, position: n.position } : { measured: n.measured };
                const before = old[n.id];
                return [n.id, before && sameCardState(before, entry) ? before : entry] as const;
            });
            const unchanged = entries.length === Object.keys(old).length && entries.every(([id, entry]) => old[id] === entry);
            return unchanged ? old : Object.fromEntries(entries);
        });
    };

    const edges = useMemo<Edge[]>(() => {
        const tableOf = (nodeId: string) => scenario.nodes.find((n) => n.id === nodeId)?.table ?? "";
        const existing = new Set(scenario.nodes.filter((n) => n.existing).map((n) => n.id));
        const each = new Set(scenario.nodes.flatMap((n) => multipliersOf(scenario, n.id).map((e) => e.id)));
        const edgeLabel = (e: PlanEdge) => {
            const lookup = tables[tableOf(e.from)]?.lookups.find((l) => l.column === e.column)?.displayName ?? e.column;
            // A lookup to an existing record is neither: there is only one record to point to.
            if (existing.has(e.to)) return lookup;
            if (!each.has(e.id)) return card.edgeSpread;
            return card.edgeEach(multipliersOf(scenario, e.from).length === 1 ? (scenario.nodes.find((n) => n.id === e.from)?.count ?? 1) : null);
        };
        return scenario.edges.map((e) => ({
            id: e.id,
            source: e.from,
            target: e.to,
            sourceHandle: e.column,
            targetHandle: "in",
            type: "step",
            // The arrow ends at the card the lookup points to; its colour comes from CSS (--xy-edge-stroke, see app.css).
            markerEnd: { type: MarkerType.ArrowClosed, width: 36, height: 36, markerUnits: "userSpaceOnUse" },
            // A wider invisible hit area, so a thin link is easy to hover and focus with the mouse.
            interactionWidth: 24,
            label: edgeLabel(e),
            // Solid and dark: "for each". Dashed and muted: "spread across" (the dash is in app.css). The words in the label and the legend say the same, so it is not told by line alone.
            className: each.has(e.id) ? "edge-per-parent" : "edge-assign",
        }));
    }, [scenario, tables, card]);

    const state = store.getState();
    const moveDragged = (dragged: ReadonlyArray<{ id: string; position: Position }>) =>
        state.moveNodes(Object.fromEntries(dragged.map((n) => [n.id, n.position])));
    return (
        <ReactFlow<TableCardNode, Edge>
            ref={stage}
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onNodeDragStop={(_, __, dragged) => moveDragged(dragged)}
            onSelectionDragStop={(_, dragged) => moveDragged(dragged)}
            onMouseMove={(e) => {
                mouse.current = { x: e.clientX, y: e.clientY };
            }}
            onMouseLeave={() => {
                mouse.current = null;
            }}
            onPaneClick={() => {
                state.select(null);
                onEmptyClick?.();
            }}
            onNodeClick={(e) => {
                if (!e.ctrlKey && !e.metaKey && !e.shiftKey) onCardOpen?.();
            }}
            // Enter on a focused card selects it (React Flow does that first) and moves on to the inspector, where it is edited.
            onKeyDown={(e) => {
                if (e.key !== "Enter" || !(e.target instanceof HTMLElement) || !e.target.classList.contains("react-flow__node")) return;
                // The inspector shows the card after this event has been handled.
                setTimeout(() => focusArea("inspector"), 0);
            }}
            // While a connection is dragged, ports that cannot take it (wrong table, cycle) refuse the drop.
            isValidConnection={(c) => {
                const column = lookupColumnOf(c);
                return column === null || state.canConnect(c.source, column, c.target);
            }}
            onConnect={(c) => {
                const column = lookupColumnOf(c);
                if (column !== null) state.connect(c.source, column, c.target);
                else state.connectAny(c.source, c.target);
            }}
            // Delete and Backspace are handled by useDeleteShortcut, which also stays out of dialogs.
            deleteKeyCode={null}
            onDragOver={(e) => {
                if (e.dataTransfer.types.includes(TABLE_DRAG_TYPE)) {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "copy";
                }
            }}
            onDrop={(e) => {
                const table = e.dataTransfer.getData(TABLE_DRAG_TYPE);
                if (!table) return;
                e.preventDefault();
                void state.addTable(table, screenToFlowPosition({ x: e.clientX, y: e.clientY }));
            }}
            // null: the arrowheads take their colour from CSS (see .stage in app.css), not the built-in grey.
            defaultMarkerColor={null}
            proOptions={{ hideAttribution: true }}
            // How near to a port the pointer may let go of a link and still bind it; the ports are small.
            connectionRadius={32}
            minZoom={0.3}
            maxZoom={1.5}
        >
            <Background variant={BackgroundVariant.Lines} gap={24} />
            {scenario.nodes.length === 0 && <p className="stage-empty">{m.empty}</p>}
            <Panel position="bottom-left" className="stage-tools nokey">
                <button
                    type="button"
                    className="icon-btn"
                    aria-label={undoText.undo}
                    title={undoText.undoTitle}
                    disabled={!canUndo}
                    onClick={() => state.undo()}
                >
                    <Icon name="undo" size={16} />
                </button>
                <button
                    type="button"
                    className="icon-btn"
                    aria-label={undoText.redo}
                    title={undoText.redoTitle}
                    disabled={!canRedo}
                    onClick={() => state.redo()}
                >
                    <Icon name="redo" size={16} />
                </button>
                <button
                    type="button"
                    className="icon-btn"
                    aria-label={m.fitView}
                    title={m.fitViewTitle}
                    disabled={scenario.nodes.length === 0}
                    onClick={() => void fitView({ maxZoom: 1, duration: motionDuration(200) })}
                >
                    <Icon name="fit" size={16} />
                </button>
            </Panel>
            {scenario.edges.length > 0 && <LinkLegend />}
            <UndoNotice store={store} />
        </ReactFlow>
    );
}

/**
 * What the two kinds of link mean: a sample line and a word each (never colour alone), the full sentence as tooltip and for
 * screen readers. One row, so it takes little of the canvas.
 */
function LinkLegend() {
    const m = useMessages().card;
    const item = (kind: "each" | "spread", word: string, text: string) => (
        <div title={text}>
            <dt>
                <svg width="32" height="8" aria-hidden="true">
                    <line x1="0" y1="4" x2="32" y2="4" className={`legend-${kind}`} />
                </svg>
                {word}
            </dt>
            <dd className="visually-hidden">{text}</dd>
        </div>
    );
    return (
        <Panel position="bottom-right" className="link-legend nokey">
            <p className="visually-hidden">{m.legendLabel}</p>
            <dl>
                {item("each", m.legendEach, m.legendEachText)}
                {item("spread", m.legendSpread, m.legendSpreadText)}
            </dl>
        </Panel>
    );
}

/** The plan canvas: cards for tables, edges for lookups. */
export function Canvas(props: CanvasProps) {
    const m = useMessages().canvas;
    return (
        <main className="stage" aria-label={m.label} data-area="canvas" tabIndex={-1}>
            <ReactFlowProvider>
                <Flow {...props} />
            </ReactFlowProvider>
        </main>
    );
}
