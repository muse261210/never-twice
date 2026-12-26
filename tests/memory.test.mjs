import assert from "node:assert";
import { SharedMemory, solveBug } from "../memory.js";

const bug1 = { id: "B1", title: "Safari login loop", symptom: "safari login cookie",
  tags: ["safari", "login"], knownFix: "SameSite=None; Secure", rationale: "ITP" };
const bug2 = { id: "B2", title: "Safari session lost", symptom: "safari login session cookie",
  tags: ["safari", "login"], knownFix: "SameSite=None; Secure", rationale: "same" };

const mem = new SharedMemory();
const first = solveBug(mem, bug1);
assert.equal(first.reused, false);
assert.equal(mem.entries.length, 2); // fix + decision trace

const second = solveBug(mem, bug2);
assert.equal(second.reused, true);
assert.ok(second.provenance);
assert.ok(second.workUnits < first.workUnits);

const baseline = solveBug(new SharedMemory(), bug2, { useMemory: false });
assert.equal(baseline.reused, false);
assert.equal(baseline.workUnits, first.workUnits);

console.log("all tests passed");
