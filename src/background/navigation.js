import { trackNavigation, finishNavigation } from "./provenance.js";
import { sanitizeEventUrl } from "../core/sanitizer.js";
import { SESSION_KEY_PREFIX } from "../core/constants.js";
import {
  findProfileForUrl,
  isAllowedTopLevelUrl,
  isWebUrl
} from "../core/domain.js";
import { getEffectivePolicy } from "../core/policy.js";
import { getProfileById } from "../core/profiles.js";
import { hasRiskyExtension } from "../core/risk.js";

let handlersRegistered = false;
const tabContextCache = new Map();

function contextKey(tabId) {
  return `${SESSION_KEY_PREFIX}${tabId}`;
}

export function peekTabContext(tabId) {
  if (!Number.isInteger(tabId) || tabId < 0) return null;
  return tabContextCache.get(tabId) || null;
}

export async function readTabContext(tabId) {
  if (!Number.isInteger(tabId) || tabId < 0) return null;
  const cached = peekTabContext(tabId);
  if (cached) return cached;

  const key = contextKey(tabId);
  const stored = await chrome.storage.session.get(key);
  const context = stored[key] || null;
  if (context) context.url = sanitizeEventUrl(context.url);
  if (peekTabContext(tabId)) return peekTabContext(tabId);
  if (context) tabContextCache.set(tabId, context);
  return context;
}

export async function rememberTabContext(tabId, url, config, inherited = null) {
  if (!Number.isInteger(tabId) || tabId < 0) return;
  const profile = inherited || findProfileForUrl(config, url);
  if (!profile) return forgetTabContext(tabId);
  const key = contextKey(tabId);
  const context = {
    url: sanitizeEventUrl(url),
    profileId: profile.id,
    committedAt: Date.now()
  };
  tabContextCache.set(tabId, context);
  await chrome.storage.session.set({ [key]: context });
}

async function forgetTabContext(tabId) {
  if (!Number.isInteger(tabId) || tabId < 0) return;
  tabContextCache.delete(tabId);
  await chrome.storage.session.remove(contextKey(tabId));
}

function previousProfile(config, context) {
  if (!context) return null;
  const profile = getProfileById(config, context.profileId) || findProfileForUrl(config, context.url);
  return profile?.enabled ? profile : null;
}

export async function activeProfile(config, tabId, url) {
  const direct = findProfileForUrl(config, url);
  const retained = previousProfile(config, await readTabContext(tabId));
  return retained && getEffectivePolicy(retained).blockExternalNavigation ? retained : direct;
}

export function registerNavigationHandlers({ readConfig, appendEvent }) {
  if (handlersRegistered) return;
  handlersRegistered = true;

  chrome.webNavigation.onBeforeNavigate.addListener(async (details) => {
    if (!isWebUrl(details.url)) return;
    const prior = readTabContext(details.tabId).catch(() => null);
    trackNavigation(details, prior);
    if (details.frameId !== 0) return;

    try {
      const [config, context] = await Promise.all([
        readConfig(),
        prior
      ]);
      const profile = previousProfile(config, context);
      if (!profile) return;

      const policy = getEffectivePolicy(profile);
      if (policy.blockDownloads && hasRiskyExtension(details.url)) {

        await appendEvent({
          type: "dangerous-download",
          action: "observed",
          profileId: profile.id,
          sourceUrl: context?.url || "",
          targetUrl: details.url,
          sourceLayer: "navigation",
          decisionCandidate: policy.recordDecisionCandidate
        });
        return;
      }

      if (isAllowedTopLevelUrl(details.url, profile) || !policy.logExternalNavigation) return;

      await appendEvent({
        type: "external-navigation",
        action: "observed",
        profileId: profile.id,
        sourceUrl: context?.url || "",
        targetUrl: details.url,
        sourceLayer: "navigation",
        decisionCandidate: policy.recordDecisionCandidate
      });
    } catch {
      // Navigation must not be interrupted by logging failures.
    }
  });

  chrome.webNavigation.onErrorOccurred.addListener(finishNavigation);
  chrome.webNavigation.onCommitted.addListener(async (details) => {
    finishNavigation(details);
    if (details.frameId !== 0) return;

    try {
      const [config, context] = await Promise.all([
        readConfig(),
        readTabContext(details.tabId)
      ]);
      const profile = previousProfile(config, context);

      const explicit = ["typed", "auto_bookmark", "keyword", "keyword_generated"].includes(details.transitionType)
        || details.transitionQualifiers?.some((flag) => ["from_address_bar", "forward_back"].includes(flag));
      const inherited = !explicit && profile && getEffectivePolicy(profile).blockExternalNavigation
        && !isAllowedTopLevelUrl(details.url, profile) && (isWebUrl(details.url) || details.url === "about:blank");
      await rememberTabContext(details.tabId, details.url, config, inherited ? profile : null);
      if (inherited) {
        await appendEvent({
          type: "escape-committed",
          action: "detected",
          profileId: profile.id,
          sourceUrl: context?.url || "",
          targetUrl: details.url,
          sourceLayer: "navigation"
        });
      }
    } catch {
      // A later bridge initialization or navigation will rebuild the context.
    }
  });

  chrome.webNavigation.onCreatedNavigationTarget.addListener(async (details) => {
    try {
      const source = Promise.all([
        chrome.tabs.get(details.sourceTabId).catch(() => ({})), readConfig(), readTabContext(details.sourceTabId)
      ]).then(([sourceTab, config, context]) => {
        const profile = previousProfile(config, context) || findProfileForUrl(config, sourceTab.url);
        return {sourceTab, config, profile};
      });
      trackNavigation({...details, frameId:0}, source.then(({profile,sourceTab}) => profile
        ? {profileId:profile.id, url:sanitizeEventUrl(sourceTab.url)} : null).catch(() => null));
      const {sourceTab, config, profile} = await source;
      if (!profile || isAllowedTopLevelUrl(details.url, profile)) return;

      const policy = getEffectivePolicy(profile);
      if (!policy.logExternalNavigation) return;

      const child = await chrome.tabs.get(details.tabId);
      const current = child.pendingUrl || child.url;
      if (current && current !== details.url && current !== "about:blank") return;
      await rememberTabContext(details.tabId, sourceTab.url, config, profile);

      let action = "observed";
      if (policy.blockExternalNavigation) {
        try {
          const child = await chrome.tabs.get(details.tabId);
          const current = child.pendingUrl || child.url;
          if (current && current !== details.url && current !== "about:blank") return;
          await chrome.tabs.remove(details.tabId);
          action = "closed";
        } catch {
          action = "observed";
        }
      }

      await appendEvent({
        type: "spawned-navigation",
        action,
        profileId: profile.id,
        sourceUrl: sourceTab.url || "",
        targetUrl: details.url,
        sourceLayer: "navigation",
        decisionCandidate: policy.recordDecisionCandidate
      });
    } catch {
      // The source or target tab may have closed before the handler ran.
    }
  });

  chrome.tabs.onRemoved.addListener((tabId) => {
    forgetTabContext(tabId).catch(() => undefined);
  });
}

export async function bootstrapTabContexts(config) {
  const tabs = await chrome.tabs.query({});
  await Promise.all(tabs.map(async (tab) => {
    const previous = await readTabContext(tab.id);
    if (!previous && findProfileForUrl(config, tab.url)) await rememberTabContext(tab.id, tab.url, config);
  }));
}
