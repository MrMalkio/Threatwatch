import { publicHostname } from "../src/core/domain.js";
import { day } from "../src/core/reports.js";

// Intake validation only. There is deliberately no install or publish operation.
export function reviewCandidate(record, now) {
  const {host, role, evidence, observed, retest, ownership, availability, risk, status, mode} = record;
  if (Object.keys(record).sort().join() !== "availability,evidence,host,mode,observed,ownership,retest,risk,role,status" ||
      !host || host !== publicHostname(host) || !["source","redirector","distributor","destination"].includes(role) ||
      !Array.isArray(evidence) || evidence.length < 1 || evidence.length > 5 ||
      !evidence.every(ref => typeof ref === "string" && /^[a-z0-9-]{1,64}$/.test(ref)) ||
      ![now,observed,retest].every(Number.isSafeInteger) || observed > now || retest <= observed ||
      !["unknown","confirmed","changed"].includes(ownership) ||
      !["unknown","unreachable","landing","catalog","reported playback"].includes(availability) ||
      !["unknown","elevated","high"].includes(risk) || !["historical","pending","reviewed","disputed"].includes(status) ||
      !["strict","review only"].includes(mode)) throw Error("Invalid candidate");
  if (status !== "reviewed" || ownership !== "confirmed" || new Set(evidence).size < 2 ||
      now >= retest || now - observed > 30 * day || risk === "unknown") return "hold";
  return role === "source" && mode === "strict" ? "profile review" : "destination review";
}
