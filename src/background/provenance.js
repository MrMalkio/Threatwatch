// No persistent request history. Collisions include ordinary tabs. Overflow
// suppresses all inference until even the evicted candidates have expired.
const ttl = 2500;
const pending = new Set();
let suppressedUntil = 0;

async function digest(url) {
  if (!url || url.length > 4096 || !/^https?:\/\//i.test(url)) return null;
  const bytes = new TextEncoder().encode(url.split("#")[0]);
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)).join(".");
}

export function trackNavigation({ tabId, frameId, url }, context) {
  if (pending.size >= 128) {
    suppressedUntil = Date.now() + ttl;
    return;
  }
  const row = { tabId, frameId, at: Date.now(), key: digest(url), context };
  pending.add(row);
  const timer = setTimeout(() => pending.delete(row), ttl);
  timer.unref?.();
}

export function finishNavigation({ tabId, frameId, error }) {
  if (error === "net::ERR_ABORTED") return; // Chrome may hand navigation to Downloads.
  for (const row of pending) {
    if (row.tabId === tabId && row.frameId === frameId) row.finished = true;
  }
}

export async function correlate(item) {
  if (item.byExtensionId || item.referrer || item.incognito) return null;
  const start = Date.parse(item.startTime);
  if (!Number.isFinite(start) || Date.now() < suppressedUntil) return null;
  const keys = (await Promise.all([digest(item.url), digest(item.finalUrl)])).filter(Boolean);
  // Let concurrent download events compete before taking irreversible action.
  // The filename listener holds its own suggestion until attribution finishes.
  const candidates = [...pending];
  const matches = [];
  for (const row of candidates) {
    if (keys.includes(await row.key)) matches.push(row);
  }
  const [row] = matches;
  if (!row) return null;
  const contexts = await Promise.all(matches.map(entry => entry.context));
  if (!contexts.some(entry => entry?.profileId)) return null;
  const context = contexts[0];
  if (matches.length !== 1 || row.finished || row.used || start < row.at - 150 ||
      start > row.at + ttl || Date.now() - row.at > ttl) return { uncertain: true };
  if (row.claim !== undefined && row.claim !== item.id) {
    row.conflict = true;
    return { uncertain: true };
  }
  row.claim = item.id;
  await new Promise(resolve => setTimeout(resolve, 40));
  for (const other of pending) {
    if (other !== row && keys.includes(await other.key)) row.conflict = true;
  }
  if (row.conflict || !pending.has(row)) return { uncertain: true };
  if (row.used || row.finished || Date.now() < suppressedUntil || Date.now() - row.at > ttl) {
    return { uncertain: true };
  }
  row.used = true;
  return { ...context, tabId: row.tabId };
}
