import test from "node:test";
import assert from "node:assert/strict";
import { prepareProtectionUpdate, reconcileProtection } from "../src/background/protection.js";
import { createProfile } from "../src/core/profiles.js";

test("partial settings failure restores existing settings, scripts and DNR", async () => {
  let scripts = [], rules = [], settings = new Map();
  const types = ["popups", "notifications", "automaticDownloads"];
  global.chrome = {
    contentSettings: Object.fromEntries(types.map(type => [type, {
      async set({primaryPattern}) {
        if (type === "popups" && primaryPattern.includes("second.test")) throw Error("simulated");
        settings.set(type + primaryPattern, type);
      },
      async clear() {
        for (const [key, value] of settings) if (type === value) settings.delete(key);
      }
    }])),
    scripting: {
      getRegisteredContentScripts: async () => scripts,
      registerContentScripts: async items => scripts.push(...items),
      unregisterContentScripts: async ({ids}) => { scripts = scripts.filter(s => !ids.includes(s.id)); }
    },
    declarativeNetRequest: {
      isRegexSupported: async () => ({ isSupported:true }),
      getDynamicRules: async () => rules,
      updateDynamicRules: async ({addRules}) => { rules = addRules; }
    }
  };
  const current = { profiles:[createProfile("first.test")], blockedDomains:[] };
  await reconcileProtection(current);
  const before = structuredClone({scripts, rules, settings});
  await assert.rejects(prepareProtectionUpdate(current, {
    ...current, profiles:[...current.profiles, createProfile("second.test")]
  }), /simulated/);
  assert.deepEqual({scripts, rules, settings}, before);
});

test("rejected regex validation never mutates scripts, settings or active rules", async () => {
  const { buildRiskyDownloadRegexes } = await import("../src/core/risk.js");
  const patterns = buildRiskyDownloadRegexes();
  const candidate = { profiles:[createProfile("first.test"), createProfile("second.test")], blockedDomains:[] };
  for (const reject of patterns) {
    const calls = [];
    global.chrome = {
      declarativeNetRequest: {
        async isRegexSupported({regex, isCaseSensitive, requireCapturing}) {
          assert.equal(isCaseSensitive, false);
          assert.equal(requireCapturing, false);
          calls.push(regex);
          return { isSupported:regex !== reject, reason:"memoryLimitExceeded" };
        },
        updateDynamicRules() { assert.fail("unexpected replacement"); }
      },
      scripting:{getRegisteredContentScripts() { assert.fail("premature script change"); }}
    };
    await assert.rejects(prepareProtectionUpdate({profiles:[],blockedDomains:[]},candidate), /memoryLimitExceeded/);
    assert.deepEqual(calls, patterns.slice(0,patterns.indexOf(reject)+1));
    await assert.rejects(reconcileProtection(candidate), /memoryLimitExceeded/);
  }
});

test("atomic DNR rejection rolls back candidate scripts without touching settings", async () => {
  const { buildDynamicRules, buildRegisteredScripts } = await import("../src/core/rules.js");
  const before = { profiles:[createProfile("first.test")], blockedDomains:[] };
  const next = { ...before, profiles:[...before.profiles,createProfile("second.test")] };
  const installed = buildDynamicRules(before);
  let scripts = buildRegisteredScripts(before);
  let attempts = 0;
  global.chrome = {
    scripting: {
      getRegisteredContentScripts: async () => scripts,
      registerContentScripts: async items => scripts.push(...items),
      unregisterContentScripts: async ({ids}) => { scripts = scripts.filter(s => !ids.includes(s.id)); }
    },
    declarativeNetRequest: {
      isRegexSupported:async () => ({isSupported:true}),
      getDynamicRules:async () => [...installed,{id:7}],
      async updateDynamicRules({removeRuleIds,addRules}) {
        attempts++;
        assert.deepEqual(removeRuleIds,installed.map(rule => rule.id));
        assert.deepEqual(addRules,buildDynamicRules(next));
        throw Error("atomic update rejected");
      }
    }
  };
  await assert.rejects(prepareProtectionUpdate(before,next), /atomic update rejected/);
  assert.equal(attempts,1);
  assert.deepEqual(scripts,buildRegisteredScripts(before));
});
