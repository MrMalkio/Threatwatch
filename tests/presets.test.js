import assert from "node:assert/strict";
import test from "node:test";
import { STORAGE_KEYS } from "../src/core/constants.js";
import { addPreset, PRESETS, PRESET_VERSION, presetCatalog } from "../src/core/presets.js";
import { createProfile, normalizeConfig } from "../src/core/profiles.js";

let boot = 0;
async function initialize(stored) {
  global.chrome = { storage: { local: {
    setAccessLevel: async () => {},
    get: async () => structuredClone(stored),
    set: async values => Object.assign(stored, structuredClone(values))
  } } };
  const storage = await import(`../src/background/storage.js?boot=${++boot}`);
  return (await storage.initializeStorage()).config;
}

test("clean install seeds only existing Strict defaults and distinguishes verification from provenance", async () => {
  const config = await initialize({});
  assert.deepEqual(config.profiles.map(p => [p.domain,p.mode,p.enabled]), [
    ["cineby.tech","strict",true], ["vumoo.to","strict",true]
  ]);
  const {version,entries} = presetCatalog(config);
  assert.equal(version,1);
  assert.equal(entries.length,2);
  for (const item of entries) {
    assert.equal(item.reason,"On watchlist");
    assert.equal(item.status,"unverified");
    assert.equal(item.verifiedOn,null);
    assert.match(item.source,/0\.4\.0/);
  }
});

test("upgrades preserve a paused edited profile, exceptions, blocklist and removals", async () => {
  const custom = createProfile(PRESETS[0].domain, {
    label:"Personal", mode:"normal", enabled:false, blockPopups:false,
    blockSuspiciousDownloads:false, allowedTopLevelDomains:["player.example"]
  });
  const config = normalizeConfig({revision:15, profiles:[custom,createProfile("private.example")],
    blockedDomains:["blocked.example"]});
  const stored = {[STORAGE_KEYS.config]:structuredClone(config)};
  const updated = await initialize(stored);
  const {entries} = presetCatalog(updated);
  assert.equal(entries[0].reason,"Paused on watchlist");
  assert.equal(entries[1].reason,"");
  assert.throws(() => addPreset(updated,custom.domain,PRESET_VERSION), /overlaps/);
  assert.deepEqual(updated,config);
  assert.deepEqual(await initialize(stored),config);
});

test("empty legacy and current watchlists stay empty until explicit Add", async () => {
  for (const key of [STORAGE_KEYS.legacy,STORAGE_KEYS.config]) {
    const config = await initialize({[key]:{profiles:[],blockedDomains:[]}});
    assert.deepEqual(config.profiles,[]);
    const domain = PRESETS[1].domain;
    assert.throws(() => addPreset(config,domain,PRESET_VERSION-1), /Refresh/);
    assert.throws(() => addPreset(config,"unknown.example",PRESET_VERSION), /unavailable/);
    addPreset(config,domain,PRESET_VERSION);
    assert.throws(() => addPreset(config,domain,PRESET_VERSION), /overlaps/);
    assert.equal(config.profiles.length,1);
    assert.equal(config.profiles[0].mode,"strict");
    assert.equal(config.profiles[0].domain,domain);
    assert.ok(config.profiles[0].enabled);
  }
});

test("subdomain collisions prevent Add and never change the existing policy", () => {
  const config = {profiles:[createProfile("media." + PRESETS[0].domain,{mode:"learn"})]};
  const before = structuredClone(config);
  assert.equal(presetCatalog(config).entries[0].reason,"Overlaps a local profile");
  assert.throws(() => addPreset(config,PRESETS[0].domain,PRESET_VERSION),/overlaps/);
  assert.deepEqual(config,before);
});
