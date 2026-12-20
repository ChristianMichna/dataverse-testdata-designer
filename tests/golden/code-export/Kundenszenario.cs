// Test data for "Kundenszenario": 9 records, made with Dataverse Testdata Designer on 2026-12-16.
//
// Usage (.NET 8 or newer). `http` is an HttpClient whose BaseAddress is https://<org>.crm4.dynamics.com/api/data/v9.2/ (with the trailing slash)
// and that sends a bearer token:
//     await using var data = await KundenszenarioData.CreateAsync(http);   // disposing it deletes the records again
//     data["<card>"][0].Id    // the ids and values of the records, per card
//
// Every record's name starts with TDG-<RunID>-, new for every call, so parallel runs never meet. The values are fixed as of the export
// (relative dates are resolved then) and the same every time. If a run is cut short, a bulk-delete job on that prefix removes what is left.

#nullable enable
using System;
using System.Collections.Generic;
using System.Linq;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text.Json;
using System.Threading.Tasks;

public static class KundenszenarioData
{
    public static async Task<TestData> CreateAsync(HttpClient http, string? runId = null)
    {
        runId ??= NewRunId();
        var prefix = $"TDG-{runId}-";
        var dv = new Dataverse(http);

        try
        {
            var contact = await dv.CreateAsync("contacts", [
                new() { ["lastname"] = $"{prefix}Kahl" },
                new() { ["lastname"] = $"{prefix}Franzmann" },
            ]);

            var product = await dv.CreateAsync("products", [
                new() { ["name"] = $"{prefix}Zümsande-Hirsch" },
                new() { ["name"] = $"{prefix}Fust, Mohrhard und Kuschmann" },
                new() { ["name"] = $"{prefix}Dombrowski GmbH & Co. KG" },
            ]);

            var new_anfrage = await dv.CreateAsync("new_anfrages", [
                new()
                {
                    ["new_name"] = $"{prefix}Uibel-Franzis",
                    ["new_kanal"] = 100000002,
                    ["new_KundeId@odata.bind"] = $"/contacts({contact[0].Id})",
                },
                new()
                {
                    ["new_name"] = $"{prefix}Gombert-Moguenara",
                    ["new_kanal"] = 100000002,
                    ["new_KundeId@odata.bind"] = $"/contacts({contact[0].Id})",
                },
                new()
                {
                    ["new_name"] = $"{prefix}Geyer, Lamos und Pressler",
                    ["new_kanal"] = 100000001,
                    ["new_KundeId@odata.bind"] = $"/contacts({contact[1].Id})",
                },
                new()
                {
                    ["new_name"] = $"{prefix}Orth, Oschkenat und Holinski",
                    ["new_kanal"] = 100000003,
                    ["new_KundeId@odata.bind"] = $"/contacts({contact[1].Id})",
                },
            ]);
            await dv.AllAsync(new_anfrage, async row =>
            {
                await dv.UpdateAsync("new_anfrages", row.Id, new() { ["statecode"] = 0, ["statuscode"] = 100000000 });
                await dv.UpdateAsync("new_anfrages", row.Id, new() { ["statecode"] = 1, ["statuscode"] = 2 });
            });

            foreach (var (a, i) in new_anfrage.Select((a, i) => (a, i)))
                await dv.AssociateAsync("new_anfrages", a.Id, "new_anfrage_product", "products", product[i % product.Count].Id);

            return new TestData(runId, prefix, new Dictionary<string, IReadOnlyList<Row>>
            {
                ["contact"] = contact,
                ["product"] = product,
                ["new_anfrage"] = new_anfrage,
            }, dv.CleanupAsync);
        }
        catch (Exception error)
        {
            // The error to report is the original one; if the rollback fails too, the message says which records to look for.
            try { await dv.CleanupAsync(); }
            catch { throw new InvalidOperationException($"{error.Message}\nThe rollback failed too: delete the records whose names start with {prefix}", error); }
            throw;
        }
    }

    public sealed record Row(string Id, IReadOnlyDictionary<string, object?> Values);

    public sealed record TestData(string RunId, string Prefix, IReadOnlyDictionary<string, IReadOnlyList<Row>> Cards, Func<Task> CleanupAsync) : IAsyncDisposable
    {
        public IReadOnlyList<Row> this[string card] => Cards[card];

        public async ValueTask DisposeAsync() => await CleanupAsync();
    }

    private static string NewRunId()
    {
        const string letters = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
        return new string(Enumerable.Range(0, 5).Select(_ => letters[Random.Shared.Next(letters.Length)]).ToArray());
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

        // 4 requests at a time. A failure is thrown once the requests in flight are done.
        public async Task AllAsync<T>(IReadOnlyList<T> items, Func<T, Task> work)
        {
            foreach (var chunk in items.Chunk(4))
                await Task.WhenAll(chunk.Select(work));
        }

        // Creates the records and returns each with its id.
        public async Task<IReadOnlyList<Row>> CreateAsync(string entitySet, IReadOnlyList<Dictionary<string, object?>> bodies)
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

        // Looks up records that exist already; with fewer found than `size` they are used in turn.
        public async Task<IReadOnlyList<Row>> FindAsync(string url, string idColumn, int size)
        {
            var answer = await (await SendAsync(HttpMethod.Get, url)).Content.ReadFromJsonAsync<JsonElement>();
            var ids = answer.GetProperty("value").EnumerateArray().Select(r => r.GetProperty(idColumn).GetString()!).ToList();
            if (ids.Count == 0) throw new InvalidOperationException($"No record found for {Uri.UnescapeDataString(url)}");
            return Enumerable.Range(0, size).Select(i => new Row(ids[i % ids.Count], new Dictionary<string, object?>())).ToList();
        }

        public Task UpdateAsync(string entitySet, string id, Dictionary<string, object?> values) => SendAsync(HttpMethod.Patch, $"{entitySet}({id})", values);

        public Task PostAsync(string path, Dictionary<string, object?> body) => SendAsync(HttpMethod.Post, path, body);

        public Task AssociateAsync(string entitySet, string id, string relationship, string otherSet, string otherId) =>
            SendAsync(HttpMethod.Post, $"{entitySet}({id})/{relationship}/$ref", new Dictionary<string, object?> { ["@odata.id"] = new Uri(http.BaseAddress!, $"{otherSet}({otherId})").ToString() });

        public async Task CleanupAsync()
        {
            var failures = new List<string>();
            foreach (var (entitySet, id) in Enumerable.Reverse(created.ToList()))
            {
                try { await SendAsync(HttpMethod.Delete, $"{entitySet}({id})"); }
                catch (Exception error) { failures.Add(error.Message); }
            }
            created.Clear();
            if (failures.Count > 0) throw new InvalidOperationException($"Cleanup left records behind:\n{string.Join("\n", failures)}");
        }
    }
}
