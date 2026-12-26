# Never Twice

**Agents that never solve the same bug twice.**
ContextCon: Remember Everything (Yugabyte / HackerEarth) entry by Ren Noir.
Theme: [CONFIRM THEME NAME IN FORM — "Never Solve It Twice" / shared memory]

Three coding agents — a triager, a fixer, and a reviewer — share one
[Meko](https://mekodata.ai) datapack as their context layer. Before
solving, an agent recalls prior bug reports, root causes, fixes, and
decision traces from the datapack. After solving, it writes back what it
learned, with provenance, so the next agent (or the same agent next week)
reuses the fix instead of re-diagnosing from scratch. Every reuse shows
exactly which stored memory it came from — shared memory you can audit.

## How it works

```
bug report ──▶ triager ──context_search──▶ Meko datapack
                  │                            ▲   │
                  │                     memory_add  │ recall hit?
                  ▼                            │   ▼
               fixer ── solve (or reuse) ──────┘  provenance trace
                  │
               reviewer ── decision memory (memory_add, kind=decision:
                           why this fix was chosen)
```

- **Recall first:** `context_search` / `memory_search` over the datapack
  before any diagnosis.
- **Write back with provenance:** fixes and the reasoning behind them are
  stored as structured memories (`memory_add`, kinds `fix` and
  `decision`), each carrying its memory ID and author agent.
- **Measured, not claimed:** the same bug family is presented twice;
  baseline (no memory) vs memory runs report measured context size:
  52,048 vs 26,628 chars (48.8% saved) over 5 families x 2 occurrences
  on live Meko, 2026-12-25, with 5/5 exact-fix recalls.

## Status

- [x] Local prototype: shared-memory store + agent loop + reuse metric,
      tests passing. The local store is a stand-in with the planned Meko
      call shape — it is **not** Meko.
- [x] Meko MCP adapter (`meko-adapter.js`) written against the public
      Meko MCP reference, mock-tested offline.
- [x] Meko Cloud account + datapack + API key (2026-12-21/25)
- [x] Adapter verified live 2026-12-25 (49 tools; metadata is a JSON string, memory_add returns {results:[{id}]})
- [x] Measured run on real Meko 2026-12-25: 5 bug families x 2 occurrences, second-occurrence recall 5/5 (scores 0.55-0.69, query without run id), context chars 52,048 baseline vs 26,628 memory = 48.8% saved (see measured-run-2026-12-25.json, live-run.mjs)
- [ ] Public repo, demo video (<5 min), presentation, HackerEarth submit

## Run the local prototype (no account needed)

Requires Node.js 20+ (developed on Node 24). No dependencies.

```sh
node tests/memory.test.mjs        # agent-loop tests
node tests/meko-adapter.test.mjs  # adapter tests (mock MCP, offline)
node demo.mjs                     # one bug family, twice: baseline vs memory
node benchmark.mjs                # five families × two occurrences
```

Local demo output (stand-in proxy units, not tokens):
baseline 200 vs memory 110 work units for the same two bugs.

## Run against real Meko

1. Create a free Meko account at https://cloud.mekodata.ai
   (Free plan; no credit card per Meko pricing page).
2. Create a datapack for this project in the portal.
3. Create an API key under **Settings > API Keys** (shown once).
4. Copy `.env.example` to `.env` and fill in `MEKO_API_KEY` and
   `MEKO_DATAPACK_ID`. Never commit `.env`.
5. Run `node live-run.mjs` (reads MEKO_API_KEY or local .meko-key file,
   never prints it). Expected: 5 first-occurrence writes, 5/5
   second-occurrence recall hits, summary JSON written alongside.

The adapter speaks MCP (streamable HTTP, JSON-RPC) to
`https://mcp.mekodata.ai/mcp` with the API key as a Bearer token, and
uses `conversation_create`, `memory_search`/`context_search`, and
`memory_add`. (The adapter also wraps `conversation_add_message` and
`datapack_list`; the measured run below did not call them, and no
`memory_promote` or token-usage tracking is claimed.) A local fallback store
keeps the demo runnable offline.

## How the metric is measured

5 bug families (auth session, CSV export, upload 413, stale search,
DST cron), each presented twice. The diagnostic logs are synthetic
(deterministic generated log lines, ~4.7-5.4k chars each) and the fixes
are pre-written — this measures recall and context size, not an LLM
diagnosing live. Baseline ingests the full diagnostic log both times;
memory path ingests it once, then only the recalled fix text.
Character counts are measured from the actual strings; the count
excludes the recall query, other search results, and the decision
memory. Recall hit = entry kind=fix from the same run with exact fix
text, queried by title+symptom only (no run id). Raw data:
measured-run-2026-12-25.json. This measures context characters, not
model tokens — stated as such in submission copy.

## Disclosure

Built with AI assistance. Demo video is silent with English captions.
[CONFIRM WORDING AT SUBMISSION]

## License

[CHOOSE BEFORE PUBLISHING — MIT suggested]
