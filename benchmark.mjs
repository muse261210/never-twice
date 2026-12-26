// LOCAL STAND-IN benchmark — deterministic work-unit proxy, NOT Meko,
// NOT model tokens. Submission numbers must come from the real Meko run.
import { SharedMemory, solveBug } from "./memory.js";

const families = [
  ["Safari login loop", "safari login cookie", ["safari", "login", "cookie"]],
  ["Postgres pool exhausted", "postgres connection pool timeout", ["postgres", "pool"]],
  ["Redis cache stampede", "redis cache stampede thundering herd", ["redis", "cache"]],
  ["CORS preflight fails", "cors preflight options header", ["cors", "preflight"]],
  ["JWT clock skew", "jwt token expired clock skew", ["jwt", "auth"]],
];
const bugs = families.flatMap(([title, symptom, tags], i) => [
  { id: `F${i + 1}a`, title, symptom, tags, knownFix: `fix-${i + 1}`, rationale: `why-${i + 1}` },
  { id: `F${i + 1}b`, title: `${title} (again)`, symptom, tags, knownFix: `fix-${i + 1}`, rationale: `why-${i + 1}` },
]);

for (const useMemory of [false, true]) {
  const memory = new SharedMemory();
  const t0 = performance.now();
  let total = 0, reused = 0;
  for (const bug of bugs) {
    const r = solveBug(memory, bug, { useMemory });
    total += r.workUnits; if (r.reused) reused++;
  }
  const ms = performance.now() - t0;
  console.log(`${useMemory ? "memory  " : "baseline"}: bugs=${bugs.length} reused=${reused} ` +
    `workUnits=${total} wallMs=${ms.toFixed(2)} (local stand-in)`);
}
console.log("NOTE: workUnits is a fixed proxy (100 fresh / 10 reused). " +
  "Replace with measured Meko-run tokens/time before submitting.");
