import { verify } from "node:crypto";
import { publicHostname } from "../src/core/domain.js";
import { day } from "../src/core/reports.js";

const states = ["recognized","elevated","high","retired","seized","redirected","disputed","suspected clone"];

// One exact-host advisory per signed envelope. Trust roots and high-water
// marks are reviewer inputs. Never fetch, install or merge into config.
export function verifyAdvisory(bytes, signature, keys, previous, now) {
  if (!Buffer.isBuffer(bytes) || bytes.length > 4096 || !Buffer.isBuffer(signature) ||
      signature.length !== 64 || !Number.isSafeInteger(previous) || !Number.isSafeInteger(now)) throw Error("Invalid envelope");
  const data = JSON.parse(bytes.toString("utf8"));
  const {key, host, revision, issued, expires, state, recommendation} = data;
  const canonical = Buffer.from(JSON.stringify({key, host, revision, issued, expires, state, recommendation}));
  const trusted = keys.get(key);
  if (!canonical.equals(bytes) || trusted?.asymmetricKeyType !== "ed25519" ||
      !verify(null, bytes, trusted, signature)) throw Error("Untrusted advisory");
  if (!host || publicHostname(host) !== host || !Number.isSafeInteger(revision) || revision <= previous ||
      !Number.isSafeInteger(issued) || !Number.isSafeInteger(expires) || issued > now || expires <= now ||
      expires - issued > 7 * day || !states.includes(state) || recommendation !== "strict") throw Error("Invalid advisory");
  return Object.freeze({host, revision, expires, state, recommendation});
}
