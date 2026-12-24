import { parse } from "../vendor/tldts.js";
import { modeStrength } from "./policy.js";

export function publicHostname(raw) {
  if (typeof raw !== "string" || raw.length > 253 || /[\s/:@?#%\\]/.test(raw)) return "";
  const host = normalizeDomain(raw);
  if (!host) return "";
  const parsed = parse(host, { allowPrivateDomains: true });
  return parsed.isIcann || parsed.isPrivate ? host : "";
}

export function normalizeDomain(input = "") {
  const raw = String(input ?? "").trim().toLowerCase();
  if (!raw) return "";

  try {
    const parsed = new URL(raw.includes("://") ? raw : `https://${raw}`);
    if (!["https:", "http:"].includes(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password || parsed.port) return "";

    const hostname = parsed.hostname.replace(/\.$/, "");
    if (!hostname || hostname.includes("*") || hostname.length > 253) return "";
    if (!hostname.split(".").every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return "";
    const result = parse(hostname, { allowPrivateDomains: true });
    return result.domain && !result.isIp ? hostname : "";
  } catch {
    return "";
  }
}

export function hostnameFromUrl(input = "") {
  try {
    return new URL(String(input)).hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return "";
  }
}

export function matchesDomain(hostname, domain) {
  const normalizedHost = String(hostname || "").toLowerCase().replace(/\.$/, "");
  const normalizedDomain = normalizeDomain(domain);
  if (!normalizedHost || !normalizedDomain) return false;
  return normalizedHost === normalizedDomain || normalizedHost.endsWith(`.${normalizedDomain}`);
}

export function uniqueDomains(inputs = []) {
  return [...new Set(inputs.map(normalizeDomain).filter(Boolean))];
}

export function findProfileForUrl(config, url, options = {}) {
  const hostname = hostnameFromUrl(url);
  if (!hostname) return null;
  const enabledOnly = options.enabledOnly !== false;
  return config.profiles.filter(profile => (!enabledOnly || profile.enabled) && matchesDomain(hostname, profile.domain))
    .sort((a, b) => Number(b.enabled) - Number(a.enabled) || modeStrength(b.mode) - modeStrength(a.mode)
      || b.domain.length - a.domain.length)[0] || null;
}

export function isAllowedTopLevelUrl(url, profile) {
  const hostname = hostnameFromUrl(url);
  if (!hostname) return false;

  const allowedDomains = uniqueDomains([
    profile.domain,
    ...(profile.allowedTopLevelDomains || [])
  ]);

  return allowedDomains.some((domain) => matchesDomain(hostname, domain));
}

export function isWebUrl(input) {
  try {
    const parsed = new URL(String(input));
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}
