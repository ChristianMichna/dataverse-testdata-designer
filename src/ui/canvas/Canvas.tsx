import { Background, BackgroundVariant, ReactFlow, ReactFlowProvider, useReactFlow, type Edge, type NodeChangeset } from "@xyflow/react";
import "@xyflow/react/dist/base.css";
import { useEffect, useMemo, useState } from "react";
import { useStore } from "zustand";
import type { PlanStore } from "../../app/planStore";
import type { Scenario } from "../../core/plan";
import { TABLE_DRAG_TYPE } from "../components/Explorer";
import { TableCard, type TableCardNode } from "./TableCard";

const nodeTypes = { table: TableCard };

/** Card labels: the alias, else the table's display name, numbered when a table appears more than once. */
function cardLabels(scenario: Scenario, displayName: (table: string) => string): Record<string, string> {
    const unnamed = scenario.nodes.filter((n) => !n.alias);
    return Object.fromEntries(
        scenario.nodes.map((n) => {
            if (n.alias) return [n.id, n.alias];
            const same = unnamed.filter((o) => o.table === n.table);
            return [n.id, same.length > 1 ? `${displayName(n.table)} (${same.indexOf(n) + 1})` : displayName(n.table)];
        }),
    );
}

interface CanvasProps {
    store: PlanStore;
    displayName: (table: string) => string;
}

function Flow({ store, displayName }: CanvasProps) {
    const scenario = useStore(store, (s) => s.scenario);
    const selected = useStore(store, (s) => s.selected);
    const lookups = useStore(store, (s) => s.lookups);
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
    const nodes = useMemo<TableCardNode[]>(
        () =>
            scenario.nodes.map((n) => ({
                id: n.id,
                type: "table" as const,
                position: n.position,
                selected: n.id === selected,
                data: { store, label: labels[n.id] ?? n.table, logicalName: n.table, labels },
                ...live[n.id],
            })),
        [scenario, selected, labels, store, live],
    );
    const onNodesChange = (changes: NodeChangeset<TableCardNode>) => {
        const next = changes.applyTo(nodes);
        // Keyboard selection (Enter or Space on a focused card) arrives as a change, not as a click.
        const picked = next.find((n) => n.selected && n.id !== selected);
        if (picked) store.getState().select(picked.id);
        setLive(
            Object.fromEntries(next.map((n) => [n.id, n.dragging ? { measured: n.measured, dragging: true, position: n.position } : { measured: n.measured }])),
        );
    };

    const tableOf = (nodeId: string) => scenario.nodes.find((n) => n.id === nodeId)?.table ?? "";
    const edges: Edge[] = scenario.edges.map((e) => ({
        id: e.id,
        source: e.from,
        target: e.to,
        sourceHandle: e.column,
        targetHandle: "in",
        type: "smoothstep",
        label: lookups[tableOf(e.from)]?.find((l) => l.column === e.column)?.displayName ?? e.column,
        className: e.mode === "perParent" ? "edge-per-parent" : "edge-assign",
    }));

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
            onConnect={(c) => {
                if (c.sourceHandle && c.sourceHandle !== "out") state.connect(c.source, c.sourceHandle, c.target);
                else state.connectAny(c.source, c.target);
            }}
            onNodesDelete={(deleted) => deleted.forEach((n) => state.remove(n.id))}
            onEdgesDelete={(deleted) =>
                deleted.forEach((d) => {
                    const edge = scenario.edges.find((e) => e.id === d.id);
                    if (edge) state.disconnect(edge.from, edge.column);
                })
            }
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
            proOptions={{ hideAttribution: true }}
            minZoom={0.3}
            maxZoom={1.5}
        >
            <Background variant={BackgroundVariant.Lines} gap={24} />
            {scenario.nodes.length === 0 && <p className="stage-empty">Zieh eine Tabelle aus der Liste hierher oder nutze „+“ neben ihrem Namen.</p>}
        </ReactFlow>
    );
}

/** The plan canvas: cards for tables, edges for lookups. */
export function Canvas(props: CanvasProps) {
    return (
        <main className="stage" aria-label="Plan">
            <ReactFlowProvider>
                <Flow {...props} />
            </ReactFlowProvider>
        </main>
    );
}
