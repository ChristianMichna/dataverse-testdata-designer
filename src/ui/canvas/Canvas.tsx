import { Background, BackgroundVariant, MarkerType, ReactFlow, ReactFlowProvider, useReactFlow, type Edge, type NodeChangeset } from "@xyflow/react";
import "@xyflow/react/dist/base.css";
import { useEffect, useMemo, useState } from "react";
import { useStore } from "zustand";
import type { PlanStore } from "../../app/planStore";
import { cardLabels } from "../cardLabels";
import { TABLE_DRAG_TYPE } from "../components/Explorer";
import { useMessages } from "../i18n/useMessages";
import { createStableNodes, sameCardState } from "./stableNodes";
import { TableCard, type TableCardNode } from "./TableCard";

const nodeTypes = { table: TableCard };

/** The lookup column a connection starts from; null for the card-level port, which takes the first free lookup that fits. */
const lookupColumnOf = (c: { sourceHandle?: string | null }) => (c.sourceHandle && c.sourceHandle !== "out" ? c.sourceHandle : null);

interface CanvasProps {
    store: PlanStore;
    displayName: (table: string) => string;
}

function Flow({ store, displayName }: CanvasProps) {
    const m = useMessages().canvas;
    const scenario = useStore(store, (s) => s.scenario);
    const selected = useStore(store, (s) => s.selected);
    const tables = useStore(store, (s) => s.tables);
    const { screenToFlowPosition, fitView } = useReactFlow();
    // Keep every card in view when cards are added, removed or imported; React Flow measures new cards first.
    const cardCount = scenario.nodes.length;
    useEffect(() => {
        if (cardCount > 0) void fitView({ maxZoom: 1, duration: 200 });
    }, [cardCount, fitView]);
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
                    inputs: [n, n.id === selected, labels, store, displayName, live[n.id]],
                    make: () => ({
                        id: n.id,
                        type: "table" as const,
                        position: n.position,
                        selected: n.id === selected,
                        data: { store, label: labels[n.id] ?? n.table, tableName: displayName(n.table), logicalName: n.table, labels, displayName },
                        ...live[n.id],
                    }),
                })),
            ),
        [stableNodes, scenario, selected, labels, store, live, displayName],
    );
    const onNodesChange = (changes: NodeChangeset<TableCardNode>) => {
        const next = changes.applyTo(nodes);
        // Keyboard selection (Enter or Space on a focused card) arrives as a change, not as a click.
        const picked = next.find((n) => n.selected && n.id !== selected);
        if (picked) store.getState().select(picked.id);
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
    return (
        <ReactFlow<TableCardNode, Edge>
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onNodeDragStop={(_, node) => state.move(node.id, node.position)}
            onNodeClick={(_, node) => state.select(node.id)}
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
            onNodesDelete={(deleted) => deleted.forEach((n) => state.remove(n.id))}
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
