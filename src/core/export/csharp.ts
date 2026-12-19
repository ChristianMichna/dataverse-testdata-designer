/**
 * The plan as C# for .NET 8 or newer: one file with one static class, no packages. The plan comes first as plain calls, one block per card;
 * the helper that talks to the Web API follows below it, nested in the class so that several plans can sit in one project.
 */
import { RUN_ID_ALPHABET } from "../generate";
import { RUN_ID_LENGTH, runPrefix } from "../plan";
import type { ExportCard, ExportLink, ExportModel, Json, Step } from "./model";
import { partsOf, type Part } from "./tokens";

const PARALLEL = 4;
const INDENT = "    ";
const WIDTH = 120;
const DICTIONARY = "Dictionary<string, object?>";

const text = (s: string, interpolated: boolean) => {
    const escaped = JSON.stringify(s).slice(1, -1);
    return interpolated ? escaped.replaceAll("{", "{{").replaceAll("}", "}}") : escaped;
};

/** The expression for a token, inside an interpolated string; `row` is the record being worked on. */
function expression(part: Exclude<Part, { kind: "text" }>): string {
    switch (part.kind) {
        case "prefix":
            return "prefix";
        case "id":
            return "row.Id";
        case "ref":
            return `${part.variable}[${String(part.index)}].Id`;
        case "subject":
            return part.capped
                ? `string.Concat(string.Concat(row.Values[${JSON.stringify(part.column)}]).Take(200))`
                : `row.Values[${JSON.stringify(part.column)}]`;
    }
}

function stringLiteral(value: string): string {
    const parts = partsOf(value);
    if (parts.every((p) => p.kind === "text")) return `"${text(value, false)}"`;
    // A value that is one token is the expression itself.
    const [only] = parts;
    if (parts.length === 1 && only && only.kind === "subject" && only.capped) return expression(only);
    return `$"${parts.map((p) => (p.kind === "text" ? text(p.text, true) : `{${expression(p)}}`)).join("")}"`;
}

/** A number as a C# literal: whole numbers beyond int are long. */
function numberLiteral(n: number): string {
    if (Number.isInteger(n) && Math.abs(n) > 2_147_483_647 && Math.abs(n) <= Number.MAX_SAFE_INTEGER) return `${String(n)}L`;
    return String(n);
}

function literal(value: Json, indent: string, nested = true): string {
    if (typeof value === "string") return stringLiteral(value);
    if (typeof value === "number") return numberLiteral(value);
    if (value === null || typeof value !== "object") return String(value);
    if (Array.isArray(value)) {
        if (value.length === 0) return "Array.Empty<object?>()";
        return `new object?[] { ${value.map((v) => literal(v, indent + INDENT)).join(", ")} }`;
    }
    const entries = Object.entries(value).map(([key, v]) => `[${JSON.stringify(key)}] = ${literal(v, indent + INDENT)}`);
    const open = nested ? `new ${DICTIONARY}` : "new()";
    if (entries.length === 0) return `${open}()`;
    const oneLine = `${open} { ${entries.join(", ")} }`;
    if (indent.length + oneLine.length <= WIDTH && !oneLine.includes("\n")) return oneLine;
    return `${open}\n${indent}{\n${entries.map((e) => `${indent}${INDENT}${e},\n`).join("")}${indent}}`;
}

function stepCode(step: Step, indent: string): string {
    return step.kind === "update"
        ? `dv.UpdateAsync(${JSON.stringify(step.entitySet)}, row.Id, ${literal(step.values, indent, false)})`
        : `dv.PostAsync(${stringLiteral(step.path)}, ${literal(step.body, indent, false)})`;
}

function cardCode(card: ExportCard): string {
    const rows = card.rows.map((row) => `${INDENT}${literal(row, INDENT, false)},\n`).join("");
    const create = `var ${card.variable} = await dv.CreateAsync(${JSON.stringify(card.entitySet)}, [\n${rows}]);\n`;
    const [only, ...more] = card.steps;
    if (!only) return create;
    if (more.length === 0) return `${create}await dv.AllAsync(${card.variable}, row => ${stepCode(only, "")});\n`;
    const body = card.steps.map((s) => `${INDENT}await ${stepCode(s, INDENT)};\n`).join("");
    return `${create}await dv.AllAsync(${card.variable}, async row =>\n{\n${body}});\n`;
}

/** The end of a link as the records to go through; a card for an existing record stands for its first record only. */
const records = (end: ExportLink["from"]) => (end.existing ? `${end.variable}.Take(1)` : end.variable);

function linkCode({ relationship, from, to, mode }: ExportLink): string {
    const call = (a: string, b: string) =>
        `await dv.AssociateAsync(${JSON.stringify(from.entitySet)}, ${a}, ${JSON.stringify(relationship)}, ${JSON.stringify(to.entitySet)}, ${b});`;
    if (mode === "all") return `foreach (var a in ${records(from)})\n${INDENT}foreach (var b in ${records(to)})\n${INDENT}${INDENT}${call("a.Id", "b.Id")}\n`;
    // In turn: the records of `from` take the records of `to` one after the other.
    const target = to.existing ? `${to.variable}[0].Id` : `${to.variable}[i % ${to.variable}.Count].Id`;
    return `foreach (var (a, i) in ${records(from)}.Select((a, i) => (a, i)))\n${INDENT}${call("a.Id", target)}\n`;
}

const indented = (code: string, by: string) =>
    code
        .split("\n")
        .map((line) => (line === "" ? line : by + line))
        .join("\n");

function header(name: string, className: string, model: ExportModel, date: string): string {
    const lines = [
        `Test data for "${name.replaceAll("\n", " ")}": ${String(model.totalRecords)} records, made with Dataverse Testdata Designer on ${date}.`,
        "",
        "Usage (.NET 8 or newer). `http` is an HttpClient whose BaseAddress is https://<org>.crm4.dynamics.com/api/data/v9.2/ (with the trailing slash)",
        "and that sends a bearer token:",
        `    await using var data = await ${className}.CreateAsync(http);   // disposing it deletes the records again`,
        '    data["<card>"][0].Id    // the ids and values of the records, per card',
        "",
        `Every record's name starts with ${runPrefix("<RunID>")}, new for every call, so parallel runs never meet. The values are fixed as of the export`,
        "(relative dates are resolved then) and the same every time. If a run is cut short, a bulk-delete job on that prefix removes what is left.",
        ...(model.createsInvoices
            ? ["Invoices that Dataverse creates for invoiced orders are not known to cleanup; the bulk-delete job finds them by their prefix."]
            : []),
    ];
    return lines.map((l) => (l === "" ? "//" : `// ${l}`)).join("\n");
}

const PLUMBING = `public sealed record Row(string Id, IReadOnlyDictionary<string, object?> Values);

public sealed record TestData(string RunId, string Prefix, IReadOnlyDictionary<string, IReadOnlyList<Row>> Cards, Func<Task> CleanupAsync) : IAsyncDisposable
{
    public IReadOnlyList<Row> this[string card] => Cards[card];

    public async ValueTask DisposeAsync() => await CleanupAsync();
}

private static string NewRunId()
{
    const string letters = ${JSON.stringify(RUN_ID_ALPHABET)};
    return new string(Enumerable.Range(0, ${String(RUN_ID_LENGTH)}).Select(_ => letters[Random.Shared.Next(letters.Length)]).ToArray());
}

private sealed class Dataverse(HttpClient http)
{
    private readonly List<(string EntitySet, string Id)> created = [];

    private async Task<HttpResponseMessage> SendAsync(HttpMethod method, string path, object? body = null)
    {
        using var request = new HttpRequestMessage(method, path) { Content = body is null ? null : JsonContent.Create(body) };
        var response = await http.SendAsync(request);
        if (!response.IsSuccessStatusCode)
            throw new HttpRequestException($"{method} {path} failed: {(int)response.StatusCode} {await response.Content.ReadAsStringAsync()}");
        return response;
    }

    // ${String(PARALLEL)} requests at a time. A failure is thrown once the requests in flight are done.
    public async Task AllAsync<T>(IReadOnlyList<T> items, Func<T, Task> work)
    {
        foreach (var chunk in items.Chunk(${String(PARALLEL)}))
            await Task.WhenAll(chunk.Select(work));
    }

    // Creates the records and returns each with its id.
    public async Task<IReadOnlyList<Row>> CreateAsync(string entitySet, IReadOnlyList<${DICTIONARY}> bodies)
    {
        var rows = new Row[bodies.Count];
        await AllAsync(Enumerable.Range(0, bodies.Count).ToList(), async i =>
        {
            var entityId = (await SendAsync(HttpMethod.Post, entitySet, bodies[i])).Headers.GetValues("OData-EntityId").First();
            var id = entityId[(entityId.LastIndexOf('(') + 1)..^1];
            lock (created) created.Add((entitySet, id));
            rows[i] = new Row(id, bodies[i]);
        });
        return rows;
    }

    // Looks up records that exist already; with fewer found than \`size\` they are used in turn.
    public async Task<IReadOnlyList<Row>> FindAsync(string url, string idColumn, int size)
    {
        var answer = await (await SendAsync(HttpMethod.Get, url)).Content.ReadFromJsonAsync<JsonElement>();
        var ids = answer.GetProperty("value").EnumerateArray().Select(r => r.GetProperty(idColumn).GetString()!).ToList();
        if (ids.Count == 0) throw new InvalidOperationException($"No record found for {Uri.UnescapeDataString(url)}");
        return Enumerable.Range(0, size).Select(i => new Row(ids[i % ids.Count], new ${DICTIONARY}())).ToList();
    }

    public Task UpdateAsync(string entitySet, string id, ${DICTIONARY} values) => SendAsync(HttpMethod.Patch, $"{entitySet}({id})", values);

    public Task PostAsync(string path, ${DICTIONARY} body) => SendAsync(HttpMethod.Post, path, body);

    public Task AssociateAsync(string entitySet, string id, string relationship, string otherSet, string otherId) =>
        SendAsync(HttpMethod.Post, $"{entitySet}({id})/{relationship}/$ref", new ${DICTIONARY} { ["@odata.id"] = new Uri(http.BaseAddress!, $"{otherSet}({otherId})").ToString() });

    public async Task CleanupAsync()
    {
        var failures = new List<string>();
        foreach (var (entitySet, id) in Enumerable.Reverse(created.ToList()))
        {
            try { await SendAsync(HttpMethod.Delete, $"{entitySet}({id})"); }
            catch (Exception error) { failures.Add(error.Message); }
        }
        created.Clear();
        if (failures.Count > 0) throw new InvalidOperationException($"Cleanup left records behind:\\n{string.Join("\\n", failures)}");
    }
}
`;

export function csharpCode(name: string, className: string, model: ExportModel, date: string): string {
    const body = [
        ...model.existing.map((e) => `var ${e.variable} = await dv.FindAsync(${JSON.stringify(e.url)}, ${JSON.stringify(e.idColumn)}, ${String(e.size)});\n`),
        ...model.cards.map(cardCode),
        ...(model.links.length > 0 ? [model.links.map(linkCode).join("")] : []),
    ].join("\n");
    const names = [...model.existing.map((e) => e.variable), ...model.cards.map((c) => c.variable)];
    const template = runPrefix("RUNID").replace("RUNID", "{runId}");
    const cards = names.map((n) => `${INDENT.repeat(4)}[${JSON.stringify(n)}] = ${n},\n`).join("");
    return `${header(name, className, model, date)}

using System.Net.Http.Json;
using System.Text.Json;

public static class ${className}
{
${INDENT}public static async Task<TestData> CreateAsync(HttpClient http, string? runId = null)
${INDENT}{
${INDENT}${INDENT}runId ??= NewRunId();
${INDENT}${INDENT}var prefix = $"${template}";
${INDENT}${INDENT}var dv = new Dataverse(http);

${INDENT}${INDENT}try
${INDENT}${INDENT}{
${indented(body, INDENT.repeat(3))}
${INDENT.repeat(3)}return new TestData(runId, prefix, new Dictionary<string, IReadOnlyList<Row>>
${INDENT.repeat(3)}{
${cards}${INDENT.repeat(3)}}, dv.CleanupAsync);
${INDENT}${INDENT}}
${INDENT}${INDENT}catch
${INDENT}${INDENT}{
${INDENT}${INDENT}${INDENT}// The error to report is the original one.
${INDENT}${INDENT}${INDENT}try { await dv.CleanupAsync(); } catch { }
${INDENT}${INDENT}${INDENT}throw;
${INDENT}${INDENT}}
${INDENT}}

${indented(PLUMBING, INDENT).trimEnd()}
}
`;
}
