import { assertUniqueProfileDomain, createProfile } from "./profiles.js";

// Catalog revisions are read-only choices. Clean-install defaults are separately
// authorized in createDefaultConfig. Never merge catalog rows into stored config.
export const PRESET_VERSION = 1;
export const PRESETS = Object.freeze([
  { domain: "cineby.tech", label: "Cineby" },
  { domain: "vumoo.to", label: "Vumoo" }
].map(entry => Object.freeze({
  ...entry,
  mode: "strict",
  source: "Threatwatch 0.4.0 defaults",
  status: "unverified",
  verifiedOn: null
})));

export function presetCatalog(config) {
  return {
    version: PRESET_VERSION,
    entries: PRESETS.map(preset => {
      const local = config.profiles.find(profile => profile.domain === preset.domain);
      let reason = "";
      if (preset.status === "retired") reason = "Retired";
      else if (local) reason = local.enabled ? "On watchlist" : "Paused on watchlist";
      else {
        try {
          assertUniqueProfileDomain(config, preset.domain);
        } catch {
          reason = "Overlaps a local profile";
        }
      }
      return { ...preset, reason };
    })
  };
}

export function addPreset(config, domain, version) {
  if (version !== PRESET_VERSION) throw Error("Refresh to review the current presets.");
  const preset = PRESETS.find(entry => entry.domain === domain);
  if (!preset || preset.status === "retired") throw Error("Preset unavailable.");
  assertUniqueProfileDomain(config, domain);
  config.profiles.push(createProfile(domain, { label: preset.label, mode: preset.mode }));
  return config;
}
