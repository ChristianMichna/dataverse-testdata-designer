/**
 * Test data for "Kundenszenario": 9 records, made with Dataverse Testdata Designer on 2026-12-16.
 *
 * Usage (Node 18 or newer):
 *     const data = await createTestData("https://<org>.crm4.dynamics.com", token);
 *     data.<card>[0].id     // the ids and values of the records, per card
 *     await data.cleanup(); // e.g. in afterAll
 *
 * Every record's name starts with TDG-<RunID>-, new for every call, so parallel runs never meet. The values are fixed as of the export
 * (relative dates are resolved then) and the same every time. If a run is cut short, a bulk-delete job on that prefix removes what is left.
 */

export async function createTestData(environmentUrl, token, runId = newRunId()) {
    const prefix = `TDG-${runId}-`;
    const { all, create, update, associate, cleanup } = dataverse(environmentUrl, token);

    try {
        const contact = await create("contacts", [
            { lastname: `${prefix}Kahl` },
            { lastname: `${prefix}Franzmann` },
        ]);

        const product = await create("products", [
            { name: `${prefix}Zümsande-Hirsch` },
            { name: `${prefix}Fust, Mohrhard und Kuschmann` },
            { name: `${prefix}Dombrowski GmbH & Co. KG` },
        ]);

        const new_anfrage = await create("new_anfrages", [
            {
                new_name: `${prefix}Uibel-Franzis`,
                new_kanal: 100000002,
                "new_KundeId@odata.bind": `/contacts(${contact[0].id})`,
            },
            {
                new_name: `${prefix}Gombert-Moguenara`,
                new_kanal: 100000002,
                "new_KundeId@odata.bind": `/contacts(${contact[0].id})`,
            },
            {
                new_name: `${prefix}Geyer, Lamos und Pressler`,
                new_kanal: 100000001,
                "new_KundeId@odata.bind": `/contacts(${contact[1].id})`,
            },
            {
                new_name: `${prefix}Orth, Oschkenat und Holinski`,
                new_kanal: 100000003,
                "new_KundeId@odata.bind": `/contacts(${contact[1].id})`,
            },
        ]);
        await all(new_anfrage, async (row) => {
            await update("new_anfrages", row.id, { statecode: 0, statuscode: 100000000 });
            await update("new_anfrages", row.id, { statecode: 1, statuscode: 2 });
        });

        for (const [i, a] of new_anfrage.entries()) await associate("new_anfrages", a.id, "new_anfrage_product", "products", product[i % product.length].id);

        return { runId, prefix, cleanup, contact, product, new_anfrage };
    } catch (error) {
        // The error to report is the original one; if the rollback fails too, the message says which records to look for.
        await cleanup().catch(() => {
            throw new Error(`${String(error)}\nThe rollback failed too: delete the records whose names start with ${prefix}`);
        });
        throw error;
    }
}

function newRunId() {
    const letters = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
    return Array.from({ length: 5 }, () => letters[Math.floor(Math.random() * letters.length)]).join("");
}

function dataverse(environmentUrl, token) {
    const api = `${environmentUrl.replace(/\/$/, "")}/api/data/v9.2/`;
    const created = [];

    async function send(method, path, body) {
        const response = await fetch(api + path, {
            method,
            headers: { Authorization: `Bearer ${token}`, Accept: "application/json", "Content-Type": "application/json" },
            body: body && JSON.stringify(body),
        });
        if (!response.ok) throw new Error(`${method} ${path} failed: ${response.status} ${await response.text()}`);
        return response;
    }

    // 4 requests at a time; the results keep the order of the items. A failure is thrown once the requests in flight are done.
    async function all(items, work) {
        const results = [];
        for (let i = 0; i < items.length; i += 4) {
            for (const result of await Promise.allSettled(items.slice(i, i + 4).map(work))) {
                if (result.status === "rejected") throw result.reason;
                results.push(result.value);
            }
        }
        return results;
    }

    // Creates the records and returns each with its id.
    const create = (entitySet, bodies) =>
        all(bodies, async (body) => {
            const entityId = (await send("POST", entitySet, body)).headers.get("OData-EntityId");
            if (!entityId) throw new Error(`The answer to creating a record in ${entitySet} has no OData-EntityId header.`);
            const id = entityId.slice(entityId.lastIndexOf("(") + 1, -1);
            created.push([entitySet, id]);
            return { ...body, id };
        });

    // Looks up records that exist already; with fewer found than `size` they are used in turn.
    async function find(url, idColumn, size) {
        const { value } = await (await send("GET", url)).json();
        if (value.length === 0) throw new Error(`No record found for ${decodeURIComponent(url)}`);
        return Array.from({ length: size }, (_, i) => ({ id: String(value[i % value.length]?.[idColumn]) }));
    }

    async function cleanup() {
        const failures = [];
        for (const [entitySet, id] of created.splice(0).reverse()) {
            await send("DELETE", `${entitySet}(${id})`).catch((error) => failures.push(String(error)));
        }
        if (failures.length > 0) throw new Error(`Cleanup left records behind:\n${failures.join("\n")}`);
    }

    return {
        all,
        create,
        find,
        cleanup,
        update: (entitySet, id, values) => send("PATCH", `${entitySet}(${id})`, values),
        post: (path, body) => send("POST", path, body),
        associate: (entitySet, id, relationship, otherSet, otherId) =>
            send("POST", `${entitySet}(${id})/${relationship}/$ref`, { "@odata.id": `${api}${otherSet}(${otherId})` }),
    };
}
