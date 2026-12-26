// Mock-MCP tests for meko-adapter.js. No network, no real Meko account:
// a fake fetchFn speaks JSON-RPC + SSE framing like streamable-HTTP MCP.
import assert from "node:assert";
import { MekoMcpClient, MekoMemory, solveBugAsync, unwrapToolResult } from "../meko-adapter.js";

const store = [];
const calls = [];
function fakeFetch(url, opts) {
  const req = JSON.parse(opts.body);
  calls.push(req.method === "tools/call" ? req.params.name : req.method);
  assert.equal(opts.headers.Authorization, "Bearer test-key");
  const reply = (result) => ({
    ok: true, status: 200,
    headers: { get: (h) => (h === "mcp-session-id" ? "sess-1" : null) },
    text: async () => `event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: req.id, result })}\n\n`,
  });
  if (req.method === "initialize") return reply({ protocolVersion: "2025-03-26" });
  if (req.method === "notifications/initialized")
    return { ok: true, status: 202, headers: { get: () => null }, text: async () => "" };
  const { name, arguments: a } = req.params;
  const wrap = (obj) => reply({ content: [{ type: "text", text: JSON.stringify(obj) }] });
  if (name === "conversation_create") return wrap({ conversation_id: "conv-1" });
  if (name === "memory_add") { store.push(a); return wrap({ memory_id: `meko-mem-${store.length}` }); }
  if (name === "memory_search") {
    const terms = a.query.toLowerCase().split(/\W+/).filter(Boolean);
    const results = store
      .map((m, i) => ({ id: `meko-mem-${i + 1}`, text: m.text,
        score: terms.filter((t) => m.text.toLowerCase().includes(t)).length }))
      .filter((r) => r.score > 0).sort((x, y) => y.score - x.score);
    return wrap({ results });
  }
  if (name === "datapack_list") return wrap([{ datapack_id: "dp-1", datapack_name: "never-twice" }]);
  throw new Error(`unexpected tool ${name}`);
}

assert.deepEqual(unwrapToolResult({ structuredContent: { a: 1 } }), { a: 1 });
assert.equal(unwrapToolResult({ content: [{ type: "text", text: "hi" }] }), "hi");
assert.throws(() => new MekoMcpClient({ apiKey: "" }), /MEKO_API_KEY/);

const client = new MekoMcpClient({ apiKey: "test-key", fetchFn: fakeFetch });
const mem = new MekoMemory({ client, datapackId: "dp-1" });

const bug1 = { id: "B1", title: "Safari login loop", symptom: "safari login cookie",
  tags: ["safari", "login"], knownFix: "SameSite=None; Secure", rationale: "ITP" };
const bug2 = { id: "B2", title: "Safari session lost", symptom: "safari login session cookie",
  tags: ["safari", "login"], knownFix: "SameSite=None; Secure", rationale: "same" };

const first = await solveBugAsync(mem, bug1);
assert.equal(first.reused, false);
assert.equal(store.length, 2); // fix + decision, as memory_add calls
assert.ok(store.every((m) => m.datapack_id === "dp-1" && m.conversation_id === "conv-1"));

const second = await solveBugAsync(mem, bug2);
assert.equal(second.reused, true);
assert.equal(second.provenance, "meko-mem-1");
assert.ok(second.workUnits < first.workUnits);

const packs = await mem.listDatapacks();
assert.equal(packs[0].datapack_name, "never-twice");
assert.deepEqual(calls.slice(0, 2), ["initialize", "notifications/initialized"]);

console.log("meko-adapter mock tests passed (no real Meko contacted)");
