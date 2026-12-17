import { Background, BackgroundVariant, MarkerType, Panel, ReactFlow, ReactFlowProvider, useReactFlow, type Edge, type NodeChangeset } from "@xyflow/react";
import "@xyflow/react/dist/base.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useStore } from "zustand";
import type { PlanStore } from "../../app/planStore";
import type { Position } from "../../core/plan";
import { cardLabels } from "../cardLabels";
import { TABLE_DRAG_TYPE } from "../components/Explorer";
import { Icon } from "../components/Icon";
import { UndoNotice } from "../components/UndoNotice";
import { useMessages } from "../i18n/useMessages";
import { motionDuration } from "../motion";
import { useCardShortcuts, useUndoShortcuts } from "./cardShortcuts";
import { orderedSelection } from "./orderedSelection";
import { createStableNodes, sameCardState } from "./stableNodes";
import { TableCard, type TableCardNode } from "./TableCard";

const nodeTypes = { table: TableCard };

/** Space kept between a card that was panned into view and the edge of the canvas, in pixels. */
const REVEAL_MARGIN = 24;

/** The lookup column a connection starts from; null for the card-level port, which takes the first free lookup that fits. */
const lookupColumnOf = (c: { sourceHandle?: string | null }) => (c.sourceHandle && c.sourceHandle !== "out" ? c.sourceHandle : null);

interface CanvasProps {
    store: PlanStore;
    displayName: (table: string) => string;
}

function Flow({ store, displayName }: CanvasProps) {
    const messages = useMessages();
    const m = messages.canvas;
    const undoText = messages.undo;
    const canUndo = useStore(store, (s) => s.past.length > 0);
    const canRedo = useStore(store, (s) => s.future.length > 0);
    const scenario = useStore(store, (s) => s.scenario);
    const selection = useStore(store, (s) => s.selection);
    const tables = useStore(store, (s) => s.tables);
    const revision = useStore(store, (s) => s.revision);
    const { screenToFlowPosition, fitView, setViewport, getViewport, getInternalNode } = useReactFlow();
    const stage = useRef<HTMLDivElement>(null);
    // Where the mouse is over the canvas (screen coordinates), so Ctrl+V pastes there even after the view was zoomed or panned.
    const mouse = useRef<{ x: number; y: number } | null>(null);
    const mousePosition = useCallback((): Position | null => (mouse.current ? screenToFlowPosition(mouse.current) : null), [screenToFlowPosition]);
    useCardShortcuts(store, mousePosition);
    useUndoShortcuts(store);
    // The whole plan is shown when it is loaded, imported or gets its first card. After that the view stays where the
    // user put it: a new card is only panned into view (the zoom is kept), so the canvas never jumps under the cursor.
    const known = useRef<{ ids: Set<string>; revision: number } | null>(null);
    const nodeIds = scenario.nodes.map((n) => n.id).join("|");
    useEffect(() => {
        const ids = new Set(nodeIds ? nodeIds.split("|") : []);
        const before = known.current;
        known.current = { ids, revision };
        if (ids.size === 0) return;
        if (!before || before.revision !== revision || before.ids.size === 0) {
            void fitView({ maxZoom: 1, duration: motionDuration(200) });
            return;
        }
        const added = [...ids].filter((id) => !before.ids.has(id));
        if (added.length === 0) return;
        const area = stage.current?.getBoundingClientRect();
        if (!area) return;
        const { x, y, zoom } = getViewport();
        // The new cards' box on screen, then the smallest shift that brings all of it in view with some margin.
        const boxes = added.flatMap((id) => {
            const node = getInternalNode(id);
            if (!node) return [];
            const { width = 240, height = 120 } = node.measured;
            const left = node.internals.positionAbsolute.x * zoom + x;
            const top = node.internals.positionAbsolute.y * zoom + y;
            return [{ left, top, right: left + width * zoom, bottom: top + height * zoom }];
        });
        if (boxes.length === 0) return;
        const box = {
            left: Math.min(...boxes.map((b) => b.left)),
            top: Math.min(...boxes.map((b) => b.top)),
            right: Math.max(...boxes.map((b) => b.right)),
            bottom: Math.max(...boxes.map((b) => b.bottom)),
        };
        const shift = (low: number, high: number, size: number) =>
            low < REVEAL_MARGIN ? REVEAL_MARGIN - low : high > size - REVEAL_MARGIN ? Math.max(size - REVEAL_MARGIN - high, REVEAL_MARGIN - low) : 0;
        const dx = shift(box.left, box.right, area.width);
        const dy = shift(box.top, box.bottom, area.height);
        if (dx !== 0 || dy !== 0) void setViewport({ x: x + dx, y: y + dy, zoom }, { duration: motionDuration(200) });
    }, [nodeIds, revision, fitView, setViewport, getViewport, getInternalNode]);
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
            label: tables[tableOf(e.from)]?.lookups.find((l) => l.column === e.column)?.displayName ?? e.column,
            className: e.mode === "perParent" ? "edge-per-parent" : "edge-assign",
        }));
    }, [scenario, tables]);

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
            onPaneClick={() => state.select(null)}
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
            // Both keys delete the selected cards (not while typing: React Flow ignores keys in fields and in `.nokey` areas).
            deleteKeyCode={["Backspace", "Delete"]}
            onNodesDelete={(deleted) => state.removeNodes(deleted.map((n) => n.id))}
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
            <UndoNotice store={store} />
        </ReactFlow>
    );
}

/** The plan canvas: cards for tables, edges for lookups. */
export function Canvas(props: CanvasProps) {
    const m = useMessages().canvas;
    return (
        <main className="stage" aria-label={m.label}>
            <ReactFlowProvider>
                <Flow {...props} />
            </ReactFlowProvider>
        </main>
    );
}
