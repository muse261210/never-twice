import { SharedMemory, solveBug } from "./memory.js";

const bugs = [
  { id: "BUG-1", title: "Safari login loop", symptom: "login redirect loop safari cookie",
    tags: ["safari", "login", "cookie"],
    knownFix: "Set SameSite=None; Secure on session cookie for Safari ITP.",
    rationale: "Safari ITP blocks cross-site cookie without SameSite=None." },
  { id: "BUG-2", title: "Safari session lost after login", symptom: "safari login cookie dropped session",
    tags: ["safari", "login", "cookie"],
    knownFix: "Set SameSite=None; Secure on session cookie for Safari ITP.",
    rationale: "Same root cause as BUG-1." },
];

for (const useMemory of [false, true]) {
  const memory = new SharedMemory();
  let total = 0;
  for (const bug of bugs) {
    const r = solveBug(memory, bug, { useMemory });
    total += r.workUnits;
    console.log(`${useMemory ? "memory" : "baseline"} ${r.bug}: reused=${r.reused} work=${r.workUnits} trace=${r.trace.join(" -> ")}`);
  }
  console.log(`${useMemory ? "memory" : "baseline"} total work units: ${total}\n`);
}
