/**
 * Takes created records to their target status. All records of a group go through each step together: a state
 * change is one update request per distinct set of values, a message (win, fulfil, qualify, close) is one request
 * per record because messages cannot be batched. A record whose step fails gets no further steps.
 */
import type { TableDetail } from "../metadata";
import type { ActionRequest, DataverseWriter, RequestHeaders } from "../ports";
import { batchOrSingles, NOT_SENT, sendOneByOne, type GivenUp, type Outcome } from "./batching";
import { statusSteps, type StatusStep, type StatusTarget } from "./statusSteps";

interface Walker {
    id: string;
    detail: TableDetail;
    steps: StatusStep[];
}

interface UpdateGroup {
    detail: TableDetail;
    values: Record<string, number>;
    walkers: Walker[];
}

/** The steps all walkers take at `index`: updates grouped by the values they set, and the messages. */
function stepsAt(walkers: readonly Walker[], index: number): { updates: UpdateGroup[]; actions: Array<{ id: string; action: ActionRequest }> } {
    const updates = new Map<string, UpdateGroup>();
    const actions: Array<{ id: string; action: ActionRequest }> = [];
    for (const walker of walkers) {
        const step = walker.steps[index] as StatusStep;
        if (step.kind === "action") {
            actions.push({ id: walker.id, action: step.action });
            continue;
        }
        const key = `${walker.detail.table.logicalName}:${JSON.stringify(step.values)}`;
        const group = updates.get(key) ?? { detail: walker.detail, values: step.values, walkers: [] };
        group.walkers.push(walker);
        updates.set(key, group);
    }
    return { updates: [...updates.values()], actions };
}

/** The message for each record id whose steps failed; records not in the map reached their status. */
export async function moveToStatus(
    writer: DataverseWriter,
    givenUp: GivenUp,
    targets: readonly StatusTarget[],
    { signal, headers }: { signal?: AbortSignal; headers?: RequestHeaders } = {},
): Promise<Map<string, string>> {
    const failures = new Map<string, string>();
    const walkers = targets.map((target) => ({ id: target.id, detail: target.detail, steps: statusSteps(target) }));
    const settle = (outcomes: ReadonlyArray<Outcome<unknown>>, ids: readonly string[]) =>
        outcomes.forEach((outcome, i) => {
            if (!outcome.ok) failures.set(ids[i] as string, outcome.message);
        });
    const { updateMany } = writer;

    for (let index = 0; ; index++) {
        const due = walkers.filter((w) => !failures.has(w.id) && w.steps[index]);
        if (due.length === 0) return failures;
        if (signal?.aborted) {
            for (const walker of due) failures.set(walker.id, NOT_SENT);
            return failures;
        }
        const { updates, actions } = stepsAt(due, index);
        for (const { detail, values, walkers: group } of updates) {
            const { logicalName: table, primaryIdColumn } = detail.table;
            const outcomes = await batchOrSingles(group, {
                key: `update:${table}`,
                givenUp,
                signal,
                idempotent: true,
                batch:
                    updateMany &&
                    (async (items) => {
                        await updateMany(
                            table,
                            items.map((w) => ({ [primaryIdColumn]: w.id, ...values })),
                            headers,
                        );
                        return items.map(() => undefined);
                    }),
                single: (w) => writer.update(table, w.id, values, headers),
            });
            settle(
                outcomes,
                group.map((w) => w.id),
            );
        }
        settle(
            await sendOneByOne(actions, ({ action }) => writer.execute(action, headers), signal),
            actions.map((a) => a.id),
        );
    }
}
