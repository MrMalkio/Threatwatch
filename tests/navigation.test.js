import test from "node:test";
import assert from "node:assert/strict";
import { createProfile } from "../src/core/profiles.js";
import { registerDownloadMonitor } from "../src/background/download-monitor.js";
import * as nav from "../src/background/navigation.js";

const profile = createProfile("watch.test");
const config = { profiles: [profile] };
const events = [], cancelled = [], removed = [], session = {};
const hook = () => ({ addListener(fn) { this.fire = fn; } });
const web = {
  onBeforeNavigate: hook(), onCommitted: hook(), onErrorOccurred: hook(), onCreatedNavigationTarget: hook()
};
const downloads = {
  onCreated: hook(), onDeterminingFilename: hook(),
  pause: async () => {}, cancel: async id => cancelled.push(id),
  search: async ({ id }) => [{ state: "interrupted", exists: id === 5 }]
};
const origin = "https://watch.test";
const target = "https://other.test";
global.chrome = {
  webNavigation: web, downloads,
  tabs: {
    get: async id => ({ url: id === 1 ? origin : target }),
    query: async () => [{ id: 1, url: target }],
    onRemoved: hook(), remove: async id => removed.push(id), sendMessage: async () => {}
  },
  storage: { onChanged: hook(), session: {
    get: async () => session, set: async data => Object.assign(session, data),
    remove: async key => delete session[key]
  } }
};
const deps = { readConfig: async () => config, appendEvent: async e => events.push(e) };
nav.registerNavigationHandlers(deps);
registerDownloadMonitor(deps);
const details = (url, tabId = 1) => ({ frameId: 0, tabId, url });
async function download(id, url, extra = {}) {
  const item = { id, url, startTime: new Date().toISOString(), ...extra };
  downloads.onCreated.fire(item);
  await new Promise(resolve => downloads.onDeterminingFilename.fire(item, resolve));
}

test("observations, redirected commits, nested frames, restart and explicit exits", async () => {
  await web.onCommitted.fire(details(origin + "/private?secret"));
  assert.doesNotMatch(JSON.stringify(session), /private|secret/);
  await web.onBeforeNavigate.fire(details(target));
  assert.equal(events.at(-1).action, "observed");
  await web.onCommitted.fire({ ...details(target), transitionQualifiers: ["server_redirect"] });
  assert.equal(events.at(-1).type, "escape-committed");
  await web.onCommitted.fire({ ...details(target), frameId: 2 });
  const cold = await import("../src/background/navigation.js?cold");
  await cold.bootstrapTabContexts(config);
  assert.equal((await cold.activeProfile(config, 1, target)).id, profile.id);
  for (const exit of [{transitionType:"typed"}, {transitionQualifiers:["forward_back"]}]) {
    await web.onCommitted.fire(details(origin));
    await web.onCommitted.fire({ ...details(target), ...exit });
    assert.equal(await nav.readTabContext(1), null);
  }
});

test("spawned targets record closure only after successful removal", async () => {
  await web.onCreatedNavigationTarget.fire({sourceTabId:1, tabId:8, url:target});
  assert.deepEqual(removed, [8]);
  assert.equal(events.at(-1).action, "closed");
});

test("both checkpoints consume a unique matching navigation once, including after tab close", async () => {
  await web.onCommitted.fire(details(origin, 4));
  await web.onBeforeNavigate.fire(details(target + "/one", 4));
  await web.onBeforeNavigate.fire(details(target + "/two", 3));
  chrome.tabs.onRemoved.fire(4);
  await Promise.all([download(1, target + "/one", {finalUrl:target + "/end"}), download(2, target + "/two")]);
  assert.deepEqual(cancelled, [1]);
  assert.equal(events.at(-1).action, "cancelled");
});

test("colliding tabs, opaque responses and explicit unrelated referrers abstain", async () => {
  await web.onCommitted.fire(details(origin, 2));
  for (const id of [2,3]) await web.onBeforeNavigate.fire(details(target + "/same", id));
  await download(3, target + "/same");
  assert.equal(events.at(-1).action, "uncertain");
  await download(4, "blob:https://other.test/id");
  await download(6, target + "/same", {referrer:target});
  assert.ok(!cancelled.some(id => [3,4,6].includes(id)));
});

test("an interrupted item with residual file remains uncertain", async () => {
  await download(5, target, {referrer:origin});
  assert.equal(events.at(-1).action, "uncertain");
});

test("two simultaneous downloads competing for a single navigation both abstain", async () => {
  await web.onCommitted.fire(details(origin, 10));
  await web.onBeforeNavigate.fire(details(target + "/shared", 10));
  await Promise.all([download(7,target+"/shared"),download(8,target+"/shared")]);
  assert.ok(!cancelled.some(id => [7,8].includes(id)));
});

test("a closed child can still supply short-lived provenance", async () => {
  await web.onCreatedNavigationTarget.fire({sourceTabId:1,tabId:9,url:target+"/child"});
  chrome.tabs.onRemoved.fire(9);
  await download(9,target+"/child");
  assert.ok(cancelled.includes(9));
});
