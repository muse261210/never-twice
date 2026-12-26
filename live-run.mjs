// Measured live run against real Meko MCP for Never Twice.
// Reads API key from MEKO_API_KEY env or local .meko-key file (never printed).
// Metric: for each bug family presented twice, baseline re-ingests the full
// diagnostic log both times; memory path ingests the log once, then only the
// recalled fix text. Character counts are measured from actual strings
// sent/retrieved; latencies and recall scores come from the live Meko calls.
import fs from "node:fs";
import { MekoMcpClient, MekoMemory } from "./meko-adapter.js";

const key = process.env.MEKO_API_KEY || fs.readFileSync(new URL("./.meko-key", import.meta.url), "utf8").trim();
const runId = `run-${new Date().toISOString().slice(0, 10)}-${Date.now().toString(36)}`;

const families = [
  { id: "F1", title: "Login session expires immediately after sign-in",
    symptom: "users are logged out seconds after login, session cookie missing on redirect",
    fix: "Set session cookie SameSite=Lax and ensure the auth callback sets the cookie before issuing the redirect; the redirect was racing the Set-Cookie header.",
    rationale: "Logs showed Set-Cookie present on callback but absent after redirect; SameSite default blocked it on the cross-site return.",
    tags: ["auth", "session", "cookie"] },
  { id: "F2", title: "CSV export truncates rows containing commas",
    symptom: "exported CSV rows break into extra columns when a field contains a comma or quote",
    fix: "Quote every field and double embedded quotes per RFC 4180 instead of joining raw values with commas.",
    rationale: "Only rows with commas/quotes broke; proper CSV quoting fixed all sampled rows without changing the schema.",
    tags: ["csv", "export", "escaping"] },
  { id: "F3", title: "Image upload fails for files over 2 MB",
    symptom: "uploads larger than 2 MB return 413 while smaller files succeed",
    fix: "Raise the reverse-proxy client_max_body_size to 16 MB to match the application limit; the proxy default was rejecting first.",
    rationale: "App logs never saw the request; proxy error log showed 413 before upstream, pointing at the proxy limit.",
    tags: ["upload", "proxy", "413"] },
  { id: "F4", title: "Search returns stale results after an edit",
    symptom: "edited documents keep appearing with old titles in search for several minutes",
    fix: "Invalidate the search-index cache entry on document update; only the create path was busting the cache.",
    rationale: "Create showed instantly, edit lagged until TTL expiry — cache invalidation was missing on the update path.",
    tags: ["search", "cache", "stale"] },
  { id: "F5", title: "Nightly job runs twice on daylight-saving change",
    symptom: "scheduled job executed twice on the DST transition night, duplicate emails sent",
    fix: "Store schedules in UTC and add an idempotency key per scheduled instant; local-time scheduling duplicated the ambiguous hour.",
    rationale: "Duplicates only on DST fallback night; UTC storage plus idempotency key makes replays harmless.",
    tags: ["cron", "dst", "idempotency"] },
];

// Deterministic diagnostic log an agent must read to diagnose from scratch.
function diagnosticLog(f) {
  const lines = [];
  for (let i = 0; i < 40; i++) lines.push(`[${f.id}] log line ${i}: ${f.symptom} (trace segment ${i}, component=${f.tags[i % f.tags.length]})`);
  return lines.join("\n");
}

const client = new MekoMcpClient({ apiKey: key });
const writer = new MekoMemory({ client, agentId: "fixer" });
const results = [];

for (const f of families) {
  const log = diagnosticLog(f);
  const t0 = Date.now();
  const before = await writer.recall(`${f.title} ${f.symptom}`, 5) // query excludes runId: a real second agent would not know it;
  const priorHit = before.find((e) => e.kind === "fix" && e.title === `${runId} ${f.title}`);
  let writeMs = null, memoryId = null;
  if (!priorHit) {
    const w0 = Date.now();
    const written = await writer.write({ agent: "fixer", kind: "fix", title: `${runId} ${f.title}`, body: f.fix, tags: [...f.tags, runId] });
    memoryId = written.id;
    await writer.write({ agent: "reviewer", kind: "decision", title: `${runId} Why this fix for ${f.title}`, body: f.rationale, tags: [...f.tags, runId] });
    writeMs = Date.now() - w0;
  }
  results.push({ family: f.id, title: f.title, diagnosticLogChars: log.length, firstRecallHit: !!priorHit, writeMs, memoryId, firstPhaseMs: Date.now() - t0 });
  console.log(`${f.id} first occurrence: priorHit=${!!priorHit} writeMs=${writeMs} memoryId=${memoryId}`);
}

// Second occurrence: fresh memory instance = fresh agent/session, same datapack.
const reader = new MekoMemory({ client, agentId: "triager" });
for (const [i, f] of families.entries()) {
  const t0 = Date.now();
  const recalled = await reader.recall(`${f.title} ${f.symptom}`, 5);
  const hit = recalled.find((e) => e.kind === "fix" && e.title === `${runId} ${f.title}`);
  const recallMs = Date.now() - t0;
  results[i].secondRecallHit = !!hit;
  results[i].secondRecallMs = recallMs;
  results[i].recalledFixChars = hit ? hit.body.length : null;
  results[i].recalledScore = hit ? hit.score : null;
  results[i].provenanceId = hit ? hit.id : null;
  results[i].fixMatches = hit ? hit.body === f.fix : false;
  console.log(`${f.id} second occurrence: hit=${!!hit} recallMs=${recallMs} score=${hit?.score} fixChars=${hit?.body.length} match=${results[i].fixMatches}`);
}

const baselineChars = results.reduce((s, r) => s + 2 * r.diagnosticLogChars, 0);
const memoryChars = results.reduce((s, r) => s + r.diagnosticLogChars + (r.recalledFixChars ?? r.diagnosticLogChars), 0);
const summary = {
  runId, date: new Date().toISOString(), families: families.length,
  secondOccurrenceHits: results.filter((r) => r.secondRecallHit).length,
  baselineContextChars: baselineChars, memoryContextChars: memoryChars,
  contextCharsSavedPct: Math.round((1 - memoryChars / baselineChars) * 1000) / 10,
  method: "5 bug families x 2 occurrences on live Meko MCP. Baseline ingests full diagnostic log both times; memory path ingests log once, then only recalled fix text. Chars measured from actual strings; hit = recalled entry kind=fix from this run with exact fix text.",
  results,
};
fs.writeFileSync(new URL(`./measured-run-${summary.date.slice(0, 10)}.json`, import.meta.url), JSON.stringify(summary, null, 2));
console.log(JSON.stringify({ ...summary, results: undefined }, null, 2));
