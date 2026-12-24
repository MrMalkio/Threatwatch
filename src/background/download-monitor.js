import { correlate } from "./provenance.js";
import { STORAGE_KEYS } from "../core/constants.js";
import { findProfileForUrl } from "../core/domain.js";
import { getEffectivePolicy } from "../core/policy.js";

let handlersRegistered = false;
let cachedConfigPromise = null;
const containmentByDownloadId = new Map();

function readCachedConfig(readConfig) {
  if (!cachedConfigPromise) {
    cachedConfigPromise = Promise.resolve(readConfig())
      .catch((error) => {
        cachedConfigPromise = null;
        throw error;
      });
  }
  return cachedConfigPromise;
}

function invalidateCachedConfig(changes, areaName) {
  if (areaName === "local" && changes[STORAGE_KEYS.config]) {
    cachedConfigPromise = null;
  }
}

async function resolveProtectedContext(item, config) {
  if (item.byExtensionId) return null;
  if (item.referrer) {
    const profile = findProfileForUrl(config, item.referrer);
    return profile ? { profile, sourceUrl: item.referrer } : null;
  }
  const match = await correlate(item);
  if (!match || match.uncertain) return match;
  const profile = config.profiles.find((p) => p.enabled && p.id === match.profileId);
  return profile ? { profile, sourceUrl: match.url, tabId: match.tabId } : null;
}

async function pauseThenCancel(id) {
  await Promise.allSettled([chrome.downloads.pause(id), chrome.downloads.cancel(id)]);
  try {
    const [result] = await chrome.downloads.search({ id });
    if (result?.state === "interrupted" && result.exists === false) return "cancelled";
    if (result?.paused) return "paused";
  } catch {
    // A cancellation request alone does not establish the outcome.
  }
  return "uncertain";
}

function notifyTab(item, eventType) {
  if (!Number.isInteger(item.tabId) || item.tabId < 0) return;
  chrome.tabs.sendMessage(item.tabId, {
    type: "download-blocked-notice",
    eventType
  }).catch(() => undefined);
}

async function containDownload(item, dependencies, sourceLayer) {
  const config = await readCachedConfig(dependencies.readConfig);
  const context = await resolveProtectedContext(item, config);
  if (!context) return false;

  if (context.uncertain) {
    await dependencies.appendEvent({ type: "dangerous-download", action: "uncertain", sourceLayer });
    return true;
  }
  const policy = getEffectivePolicy(context.profile);
  if (!policy.blockDownloads) return false;

  const eventType = "dangerous-download";

  const action = await pauseThenCancel(item.id);
  if (action === "cancelled") notifyTab(context, eventType);

  await dependencies.appendEvent({
    type: eventType,
    action,
    profileId: context.profile.id,
    sourceUrl: context.sourceUrl,
    targetUrl: item.finalUrl || item.url || "",
    sourceLayer
  });

  return true;
}

function containDownloadOnce(item, dependencies, sourceLayer) {
  const existing = containmentByDownloadId.get(item.id);
  if (existing) return existing;

  const promise = containDownload(item, dependencies, sourceLayer)
    .catch(() => false)
    .then((contained) => {
      if (contained) {
        const expiry = setTimeout(() => containmentByDownloadId.delete(item.id), 5_000);
        expiry.unref?.();
      } else {
        containmentByDownloadId.delete(item.id);
      }
      return contained;
    });

  containmentByDownloadId.set(item.id, promise);
  return promise;
}

async function containAtFilenameStage(item, dependencies) {
  const firstAttempt = await containDownloadOnce(item, dependencies, "download-filename");
  if (firstAttempt) return true;

  // onCreated may run before tab/opener provenance is available. Filename
  // determination is a later browser checkpoint, so retry with fresh context.
  containmentByDownloadId.delete(item.id);
  return containDownloadOnce(item, dependencies, "download-filename");
}

export function registerDownloadMonitor({
  readConfig,
  appendEvent
}) {
  if (handlersRegistered) return;
  handlersRegistered = true;

  const dependencies = { readConfig, appendEvent };
  readCachedConfig(readConfig).catch(() => undefined);
  chrome.storage.onChanged.addListener(invalidateCachedConfig);

  chrome.downloads.onCreated.addListener((item) => {

    containDownloadOnce(item, dependencies, "download-created").catch(() => undefined);
  });

  chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
    containAtFilenameStage(item, dependencies)
      .finally(() => suggest());
    return true;
  });
}
