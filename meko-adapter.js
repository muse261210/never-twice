// Meko MCP adapter for Never Twice — verified live against Meko MCP 2026-12-25 (49 tools).
// No Meko account existed when this was written (2026-12-18). Tool names and
// typical inputs are from the public Meko MCP reference
// (https://docs.mekodata.ai/reference/mcp-server/, read 2026-12-18):
//   memory_add{text, conversation_id, agent_id, run_id, metadata, datapack_id}
//   memory_search{query, conversation_id, agent_id, limit, datapack_id, run_id}
//   context_search{query, conversation_id, agent_id, datapack_id, limit, force_source}
//   conversation_create{agent_id, session_id, datapack_id, title, run_id, metadata}
//   conversation_add_message{conversation_id, input, output, agent_id, reasoning, plan, metadata, datapack_id}
//   datapack_list{conversation_id, query, limit} / datapack_search{...}
// Endpoint: https://mcp.mekodata.ai/mcp (Meko Cloud), auth: API key from
// Settings > API Keys sent as Authorization: Bearer <key>.
// Verify exact schemas live with tools/list on first connection — the
// reference lists "typical inputs", not full JSON schemas.

const ENTRY_PREFIX = "NEVER_TWICE_ENTRY ";

export class MekoMcpClient {
  constructor({
    url = process.env.MEKO_MCP_URL || "https://mcp.mekodata.ai/mcp",
    apiKey = process.env.MEKO_API_KEY || "",
    fetchFn = globalThis.fetch,
  } = {}) {
    if (!apiKey) throw new Error("MEKO_API_KEY is not set (create one in Meko Settings > API Keys)");
    this.url = url; this.apiKey = apiKey; this.fetchFn = fetchFn;
    this.sessionId = null; this.nextId = 1; this.initialized = false;
  }

  async #rpc(method, params, { notification = false } = {}) {
    const body = { jsonrpc: "2.0", method, params };
    if (!notification) body.id = this.nextId++;
    const headers = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${this.apiKey}`,
    };
    if (this.sessionId) headers["Mcp-Session-Id"] = this.sessionId;
    const res = await this.fetchFn(this.url, {
      method: "POST", headers, body: JSON.stringify(body),
    });
    const sid = res.headers?.get?.("mcp-session-id");
    if (sid) this.sessionId = sid;
    if (notification) return null;
    const text = await res.text();
    if (!res.ok) throw new Error(`Meko MCP HTTP ${res.status}: ${text.slice(0, 300)}`);
    // Streamable HTTP may answer as JSON or as SSE (data: lines).
    let payload = null;
    try { payload = JSON.parse(text); } catch {
      for (const line of text.split(/\r?\n/)) {
        if (line.startsWith("data:")) {
          try { const p = JSON.parse(line.slice(5).trim()); if (p.id === body.id) payload = p; } catch {}
        }
      }
    }
    if (!payload) throw new Error(`Meko MCP: unparseable response: ${text.slice(0, 300)}`);
    if (payload.error) throw new Error(`Meko MCP error: ${JSON.stringify(payload.error).slice(0, 300)}`);
    return payload.result;
  }

  async connect() {
    if (this.initialized) return;
    await this.#rpc("initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "never-twice", version: "0.1.0" },
    });
    await this.#rpc("notifications/initialized", {}, { notification: true });
    this.initialized = true;
  }

  async listTools() {
    await this.connect();
    return this.#rpc("tools/list", {});
  }

  async callTool(name, args = {}) {
    await this.connect();
    const result = await this.#rpc("tools/call", { name, arguments: args });
    if (result?.isError) {
      throw new Error(`Meko tool ${name} error: ${JSON.stringify(result.content ?? result).slice(0, 300)}`);
    }
    return unwrapToolResult(result);
  }
}

// MCP tool results usually wrap payload as content:[{type:"text",text:"<json>"}]
// and/or structuredContent. Normalize both, plus plain objects.
export function unwrapToolResult(result) {
  if (result == null) return result;
  if (result.structuredContent !== undefined) return result.structuredContent;
  if (Array.isArray(result.content)) {
    const texts = result.content.filter((c) => c.type === "text").map((c) => c.text);
    if (texts.length === 1) {
      try { return JSON.parse(texts[0]); } catch { return texts[0]; }
    }
    if (texts.length > 1) return texts;
  }
  return result;
}

function parseEntry(raw) {
  // Accept the shapes memory_search/context_search plausibly return:
  // {results:[{id|memory_id, text|content, score, metadata}...]} or bare array.
  const text = raw?.text ?? raw?.content ?? raw?.memory ?? "";
  const id = raw?.id ?? raw?.memory_id ?? null;
  if (typeof text === "string" && text.startsWith(ENTRY_PREFIX)) {
    try {
      const e = JSON.parse(text.slice(ENTRY_PREFIX.length));
      return { ...e, id: e.id ?? id, score: raw?.score ?? null };
    } catch { /* fall through */ }
  }
  return {
    id, agent: raw?.agent_id ?? "unknown", kind: "note",
    title: "", body: typeof text === "string" ? text : JSON.stringify(raw),
    tags: [], score: raw?.score ?? null,
  };
}

export class MekoMemory {
  constructor({ client, datapackId = process.env.MEKO_DATAPACK_ID || undefined,
                agentId = "never-twice", useContextSearch = false } = {}) {
    if (!client) throw new Error("MekoMemory needs a MekoMcpClient");
    this.client = client; this.datapackId = datapackId;
    this.agentId = agentId; this.useContextSearch = useContextSearch;
    this.conversationId = null;
  }

  async #conversation() {
    if (this.conversationId) return this.conversationId;
    const r = await this.client.callTool("conversation_create", {
      agent_id: this.agentId,
      session_id: `never-twice-${Date.now()}`,
      title: "Never Twice bug-memory session",
      ...(this.datapackId ? { datapack_id: this.datapackId } : {}),
    });
    this.conversationId = r?.conversation_id ?? r?.id ?? null;
    if (!this.conversationId) throw new Error(`conversation_create returned no id: ${JSON.stringify(r).slice(0, 200)}`);
    return this.conversationId;
  }

  async write({ agent, kind, title, body, tags = [] }) {
    const conversation_id = await this.#conversation();
    const entry = { agent, kind, title, body, tags: tags.map((t) => t.toLowerCase()) };
    const r = await this.client.callTool("memory_add", {
      text: ENTRY_PREFIX + JSON.stringify(entry),
      conversation_id, agent_id: agent,
      metadata: JSON.stringify({ kind, title, tags: entry.tags, source: "never-twice" }), // live schema: metadata is a JSON string (verified 2026-12-25)
      ...(this.datapackId ? { datapack_id: this.datapackId } : {}),
    });
    return { ...entry, id: r?.results?.[0]?.id ?? r?.memory_id ?? r?.id ?? null, createdAt: new Date().toISOString() }; // live shape {results:[{id,memory,event}]} verified 2026-12-25
  }

  async recall(query, limit = 3) {
    const conversation_id = await this.#conversation();
    const tool = this.useContextSearch ? "context_search" : "memory_search";
    const r = await this.client.callTool(tool, {
      query, conversation_id, agent_id: this.agentId, limit,
      ...(this.datapackId ? { datapack_id: this.datapackId } : {}),
    });
    // context_search buckets: {results:{memory:[...], knowledge_base:[...], conversation:{...}}}
    let rows = [];
    if (Array.isArray(r)) rows = r;
    else if (Array.isArray(r?.results)) rows = r.results;
    else if (Array.isArray(r?.results?.memory)) rows = r.results.memory;
    else if (Array.isArray(r?.memories)) rows = r.memories;
    return rows.map(parseEntry).slice(0, limit);
  }

  // Decision trace as a Meko conversation turn (reasoning + plan fields).
  async trace({ input, output, reasoning, plan = [], agent = this.agentId }) {
    const conversation_id = await this.#conversation();
    return this.client.callTool("conversation_add_message", {
      conversation_id, input, output, agent_id: agent,
      reasoning: plan.length ? `${reasoning} Plan: ${plan.join("; ")}` : reasoning, // live schema has no plan field (verified 2026-12-25)
      ...(this.datapackId ? { datapack_id: this.datapackId } : {}),
    });
  }

  async listDatapacks() {
    const conversation_id = await this.#conversation();
    return this.client.callTool("datapack_list", { conversation_id });
  }
}

// Async twin of solveBug() in memory.js, for MekoMemory (or any async store).
export async function solveBugAsync(memory, bug, { useMemory = true } = {}) {
  const recalled = useMemory ? await memory.recall(`${bug.title} ${bug.symptom}`) : [];
  const priorFix = recalled.find((e) => e.kind === "fix");
  if (priorFix) {
    return {
      bug: bug.id, reused: true, workUnits: 10,
      fix: priorFix.body, provenance: priorFix.id,
      trace: [`recall hit ${priorFix.id} by ${priorFix.agent}`, "applied stored fix"],
    };
  }
  if (useMemory) {
    await memory.write({ agent: "fixer", kind: "fix", title: bug.title, body: bug.knownFix, tags: bug.tags });
    await memory.write({ agent: "reviewer", kind: "decision", title: `Why this fix for ${bug.title}`, body: bug.rationale, tags: bug.tags });
  }
  return {
    bug: bug.id, reused: false, workUnits: 100,
    fix: bug.knownFix, provenance: null,
    trace: ["no recall hit", "diagnosed from scratch", "wrote fix + decision trace"],
  };
}
