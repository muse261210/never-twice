// Shared-memory store for Never Twice (ContextCon prototype).
// Local stand-in with the same shape as the planned Meko datapack calls:
// write(entry) / recall(query) with provenance and decision traces.
// Swap this class for a Meko MCP adapter once Meko access is granted;
// the agent loop only depends on this interface.

export class SharedMemory {
  constructor() {
    this.entries = [];
    this.seq = 0;
  }

  write({ agent, kind, title, body, tags = [] }) {
    const entry = {
      id: `mem-${++this.seq}`,
      agent, kind, title, body,
      tags: tags.map((t) => t.toLowerCase()),
      createdAt: new Date().toISOString(),
    };
    this.entries.push(entry);
    return entry;
  }

  // Keyword recall scored by tag/title/body overlap; returns best first.
  recall(query, limit = 3) {
    const terms = query.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    return this.entries
      .map((e) => {
        const hay = `${e.title} ${e.body} ${e.tags.join(" ")}`.toLowerCase();
        const score = terms.reduce((s, t) => s + (hay.includes(t) ? 1 : 0), 0);
        return { entry: e, score };
      })
      .filter((r) => r.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((r) => r.entry);
  }
}

// One agent pass over a bug report. With memory, a recalled prior fix
// short-circuits re-diagnosis; without, the agent pays full cost.
// `workUnits` is a deterministic proxy for tokens/time in the demo;
// the real submission measures actual model tokens.
export function solveBug(memory, bug, { useMemory = true } = {}) {
  const recalled = useMemory ? memory.recall(`${bug.title} ${bug.symptom}`) : [];
  const priorFix = recalled.find((e) => e.kind === "fix");
  if (priorFix) {
    return {
      bug: bug.id, reused: true, workUnits: 10,
      fix: priorFix.body, provenance: priorFix.id,
      trace: [`recall hit ${priorFix.id} by ${priorFix.agent}`, "applied stored fix"],
    };
  }
  const fix = bug.knownFix;
  if (useMemory) {
    memory.write({
      agent: "fixer", kind: "fix", title: bug.title,
      body: fix, tags: bug.tags,
    });
    memory.write({
      agent: "reviewer", kind: "decision",
      title: `Why this fix for ${bug.title}`,
      body: bug.rationale, tags: bug.tags,
    });
  }
  return {
    bug: bug.id, reused: false, workUnits: 100,
    fix, provenance: null,
    trace: ["no recall hit", "diagnosed from scratch", "wrote fix + decision trace"],
  };
}
