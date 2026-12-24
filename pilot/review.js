// Synthetic, in-memory review only. No listener, transport, or extension import.
import { publicHostname } from "../src/core/domain.js";
import { validateReport, day } from "../src/core/reports.js";

const signals = new Map([
  ["Playback worked", ["availability", 1]], ["Playback failed", ["availability", -1]],
  ["Unreachable", ["availability", -1]], ["Broken player", ["availability", -1]],
  ["Good experience", ["experience", 1]], ["Mixed experience", ["experience", 0]],
  ["Bad experience", ["experience", -1]], ["Fake verification", ["risk", 3]],
  ["Suspicious download", ["risk", 3]], ["Clipboard or command", ["risk", 3]],
  ["Redirect or popunder", ["risk", 1]], ["Notification abuse", ["risk", 1]],
  ["External app launch", ["risk", 2]], ["Login or payment scam", ["risk", 3]]
]);

export class Review {
  #records = new Map();
  #audit = [];

  receive(actor, submission, now) {
    // Actor and cluster are trusted fixture inputs, never accepted from report fields.
    if (!actor.id || !actor.cluster || !Number.isSafeInteger(now)) throw Error("Invalid context");
    const {host, kind, category, note} = validateReport(submission);
    const key = JSON.stringify([actor.id, host, kind, category]);
    if (this.#records.has(key)) return this.#records.get(key).id;
    const rows = [...this.#records.values()];
    if (rows.length >= 500 || rows.filter(r => r.actor.id === actor.id && now - r.at < day).length >= 5) {
      throw Error("Review capacity reached");
    }
    const id = crypto.randomUUID();
    this.#records.set(key, {id, actor:{...actor}, host, kind, category, note, at:now, status:"pending"});
    return id;
  }

  inspect(host) {
    return structuredClone([...this.#records.values()].filter(r => r.host === host));
  }

  decide(id, status, reason) {
    const row = [...this.#records.values()].find(r => r.id === id);
    if (!row || !["verified","rejected","disputed","pending"].includes(status) ||
        !["independent review","appeal","spam","insufficient evidence"].includes(reason)) throw Error("Review required");
    if (status === "verified" && (reason !== "independent review" ||
        (row.kind === "Feedback" && !row.actor.eligible))) throw Error("Missing evidence");
    this.#audit.push({id, from:row.status, status, reason});
    row.status = status;
  }

  get audit() { return structuredClone(this.#audit); }

  revoke(actorId) {
    for (const [key, row] of this.#records) if (row.actor.id === actorId) this.#records.delete(key);
  }

  lookup(host, now) {
    if (!host || host !== publicHostname(host) || !Number.isSafeInteger(now)) throw Error("Invalid lookup");
    const current = new Map();
    for (const row of this.#records.values()) {
      const signal = signals.get(row.category);
      const age = now - row.at;
      if (row.host !== host || row.status !== "verified" || !signal || age < 0 || age >= 90 * day) continue;
      const [axis, value] = signal;
      const key = JSON.stringify([axis,row.actor.cluster]);
      if (current.has(key) && current.get(key).at >= row.at) continue;
      const weight = (row.actor.established ? 1 : 0.25) * 2 ** (-age / (30 * day));
      current.set(key, {axis,value,weight,at:row.at});
    }
    const result = {version:1};
    for (const axis of ["availability","experience","risk"]) {
      const rows = [...current.values()].filter(r => r.axis === axis);
      const total = rows.reduce((n,r) => n+r.weight,0);
      const mean = total ? rows.reduce((n,r) => n+r.weight*r.value,0)/total : null;
      result[axis] = {
        value:mean === null ? "unknown" : axis === "risk" ? (mean >= 2 ? "high" : "elevated") : mean,
        samples:rows.length, lastObserved:rows.length ? Math.max(...rows.map(r => r.at)) : null,
        confidence:total >= 3 ? "corroborated" : total ? "limited" : "insufficient"
      };
    }
    return result;
  }
}
