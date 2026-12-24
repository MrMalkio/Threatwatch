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
