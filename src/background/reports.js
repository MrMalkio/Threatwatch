import { validateReport, eligibility, thresholds, day, canPrompt } from "../core/reports.js";
import { publicHostname } from "../core/domain.js";

const key = "threatwatch.private.v1";
let tail = Promise.resolve();
export function reports(message, sender = {}) {
  const result = tail.then(() => transact(message, sender));
  tail = result.catch(() => {});
  return result;
}

async function eraseTicks(host) {
  const session = await chrome.storage.session.get(null);
  const keys = Object.keys(session).filter(key => key.startsWith("tw.tick.") && (!host || session[key].host === host));
  if (keys.length) await chrome.storage.session.remove(keys);
}

async function transact(message, sender) {
  const state = (await chrome.storage.local.get(key))[key] || {
    version:1, queue:[], counters:[], prompts:{enabled:false, dismissals:0, shown:[]}
  };
  const now = Date.now();
  const host = publicHostname(message.host);
  const save = () => chrome.storage.local.set({[key]:state});
  const prompts = state.prompts;
  const row = state.counters.find(item => item.host === host);
  const evidence = eligibility(row);
  switch (message.type) {
    case "reports.list":
      return { queue:state.queue, evidence, enabled:!!row, prompts:prompts.enabled, prompt:prompts.pending };
    case "reports.delete":
      state.queue = state.queue.filter(item => item.id !== message.id);
      break;
    case "reports.clear":
      await chrome.storage.local.remove(key);
      await eraseTicks();
      return {};
    case "reports.track":
      if (!host) throw Error("Select a public hostname.");
      if (message.enabled && !row) {
        if (state.counters.length >= 20) throw Error("Local evidence limit reached.");
        state.counters.push({ host, seconds:0, visits:0, moves:0, media:0 });
      } else if (!message.enabled) {
        await eraseTicks(host);
        state.counters = state.counters.filter(item => item !== row);
        if (prompts.pending === host) delete prompts.pending;
      }
      break;
    case "reports.prompts":
      prompts.enabled = message.enabled === true;
      prompts.dismissals = 0;
      if (!prompts.enabled) prompts.shown = [];
      delete prompts.pending;
      break;
    case "reports.dismiss":
      if (prompts.pending && ++prompts.dismissals >= 3) prompts.enabled = false;
      delete prompts.pending;
      break;
    case "evidence.tick": {
      if (!row || sender.frameId !== 0 || sender.tab?.incognito || !sender.tab?.active ||
          new URL(sender.url).hostname !== host || !sender.documentId) return {};
      const sessionKey = "tw.tick." + sender.tab.id;
      const last = (await chrome.storage.session.get(sessionKey))[sessionKey];
      if (last && now - last.at < 14000) return {};
      const resumed = last?.host === host && now - last.at < 60000;
      if (!resumed) row.visits = Math.min(10, row.visits + 1);
      else {
        row.seconds = Math.min(3600, row.seconds + 15);
        if (last.documentId !== sender.documentId) row.moves = Math.min(10, row.moves + 1);
        if (message.playing === true) row.media = Math.min(600, row.media + 15);
      }
      await chrome.storage.session.set({[sessionKey]:{host, documentId:sender.documentId, at:now}});
      break;
    }
    case "session.closed": {
      const sessionKey = "tw.tick." + message.tabId;
      const last = (await chrome.storage.session.get(sessionKey))[sessionKey];
      if (!last) return {};
      await chrome.storage.session.remove(sessionKey);
      const counter = state.counters.find(item => item.host === last.host);
      if (!counter || now - last.at > 60000 || prompts.pending || !eligibility(counter).experience ||
          !canPrompt(prompts, last.host, now) ||
          state.queue.some(item => item.host === last.host && item.kind === "Feedback")) return {};
      prompts.pending = last.host;
      prompts.shown = [...prompts.shown.filter(item => now - item.at < 30 * day), {host:last.host, at:now}];
      break;
    }
    case "reports.save": {
      if (message.consent !== true) throw Error("Review and approve the local record.");
      const data = validateReport(message.report);
      if (data.host !== host) throw Error("Preview the hostname again.");
      const same = state.queue.find(item => Object.keys(data).every(k => item[k] === data[k]));
      if (same) return { receipt:same };
      if (data.kind === "Feedback") {
        if (!(data.category.startsWith("Playback") ? evidence.playback : evidence.experience)) {
          throw Error("More local evidence is needed. You can report a problem immediately.");
        }
        const prior = state.queue.find(item => item.host === host && item.kind === "Feedback");
        if (prior && now - prior.created < thresholds.cooldown) throw Error("One vote per hostname every 30 days.");
        state.queue = state.queue.filter(item => item !== prior);
      }
      if (state.queue.length >= 50) throw Error("Review or delete pending reports first.");
      const receipt = { ...data, id:crypto.randomUUID(), created:now, tier:evidence.tier, consentVersion:1 };
      state.queue.unshift(receipt);
      if (prompts.pending === host) delete prompts.pending;
      await save();
      return { receipt };
    }
    default: throw Error("Invalid report command.");
  }
  await save();
  return {};
}
