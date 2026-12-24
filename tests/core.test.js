import test from "node:test";
import assert from "node:assert/strict";

import { findProfileForUrl, normalizeDomain, matchesDomain } from "../src/core/domain.js";
import { RISKY_EXTENSIONS } from "../src/core/constants.js";
import { getEffectivePolicy } from "../src/core/policy.js";
import {
  createDefaultConfig,
  createProfile,
  normalizeConfig
} from "../src/core/profiles.js";
import {
  buildRiskyContentDispositionPatterns,
  buildRiskyDownloadRegexes,
  browserMarkedDownloadDangerous,
  classifyDownloadCandidate,
  hasRiskyExtension,
  isDangerousMime,
  isForcedDownloadMime
} from "../src/core/risk.js";
import { buildDynamicRules, buildRegisteredScripts } from "../src/core/rules.js";
import { sanitizeEventUrl } from "../src/core/sanitizer.js";

test("mode policy keeps Strict-only defenses out of Normal", () => {
  const normal = getEffectivePolicy(createProfile("example.com", { mode: "normal" }));
  assert.equal(normal.logExternalNavigation, true);
  assert.equal(normal.blockExternalNavigation, false);
  assert.equal(normal.blockProtocols, false);
  assert.equal(normal.blockDownloads, false);
  assert.equal(normal.blockClipboard, false);
  assert.equal(normal.scanClickFix, false);
  assert.equal(normal.scanOverlays, false);

  const strict = getEffectivePolicy(createProfile("example.com", { mode: "strict" }));
  assert.equal(strict.blockExternalNavigation, true);
  assert.equal(strict.blockProtocols, true);
  assert.equal(strict.blockDownloads, true);
  assert.equal(strict.blockClipboard, true);
  assert.equal(strict.scanClickFix, true);
  assert.equal(strict.scanOverlays, true);

  const learn = getEffectivePolicy(createProfile("example.com", { mode: "learn" }));
  assert.equal(learn.recordDecisionCandidate, true);
});

test("event URL sanitization never falls back to caller input", () => {
  assert.equal(
    sanitizeEventUrl("https://user:pass@example.com/path?q=secret#token"),
    "https://example.com"
  );
  assert.equal(sanitizeEventUrl("mailto:person@example.com?subject=secret"), "mailto:");
  assert.equal(sanitizeEventUrl("javascript:alert(document.cookie)"), "javascript:");
  assert.equal(sanitizeEventUrl("not a url?token=secret#fragment"), "[invalid-url]");
  assert.equal(sanitizeEventUrl("\u0000https://example.com/a?x=1#y"), "https://example.com");
});

test("domain normalization is canonical and subdomain matching is explicit", () => {
  assert.equal(normalizeDomain("HTTPS://WWW.Example.com./path"), "www.example.com");
  assert.equal(normalizeDomain("https://user:pass@example.com"), "");
  assert.equal(matchesDomain("cdn.example.com", "example.com"), true);
  assert.equal(matchesDomain("badexample.com", "example.com"), false);
});

test("duplicate profiles are merged without duplicate domains or IDs", () => {
  const normalized = normalizeConfig({
    profiles: [
      {
        id: "same-id",
        domain: "EXAMPLE.com.",
        mode: "normal",
        allowedTopLevelDomains: ["example.com", "a.example"]
      },
      {
        id: "same-id",
        domain: "example.com",
        mode: "strict",
        allowedTopLevelDomains: ["example.com", "b.example"]
      },
      {
        id: "same-id",
        domain: "other.example",
        mode: "learn"
      }
    ]
  });

  assert.equal(normalized.profiles.length, 2);
  assert.equal(new Set(normalized.profiles.map((profile) => profile.id)).size, 2);
  const example = normalized.profiles.find((profile) => profile.domain === "example.com");
  assert.equal(example.mode, "strict");
  assert.deepEqual(example.allowedTopLevelDomains, ["example.com"]);
});

test("disabled profiles remain manageable without becoming active", () => {
  const profile = createProfile("disabled.example", { enabled: false });
  const config = normalizeConfig({ profiles: [profile] });
  assert.equal(findProfileForUrl(config, "https://disabled.example/path"), null);
  assert.equal(
    findProfileForUrl(config, "https://disabled.example/path", { enabledOnly: false })?.domain,
    "disabled.example"
  );
});

test("registered script IDs remain unique and install the early download guard", () => {
  const config = createDefaultConfig();
  const scripts = buildRegisteredScripts(config);
  const ids = scripts.map((script) => script.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.every((id) => id.startsWith("tw-p-")));

  const downloadScripts = scripts.filter((script) => script.js.includes("src/download-guard.js"));
  assert.equal(downloadScripts.length, config.profiles.length);
  assert.ok(downloadScripts.every((script) => (
    script.js[0] === "src/shared/download-policy-data.js" &&
    script.js.includes("src/page-guard.js")
  )));
});

test("Normal profiles receive neither external-navigation nor download DNR rules", () => {
  const config = normalizeConfig({
    profiles: [
      createProfile("normal.example", { mode: "normal" }),
      createProfile("strict.example", { mode: "strict" })
    ],
    blockedDomains: []
  });
  const rules = buildDynamicRules(config);

  assert.equal(rules.length, 4 + 2 * buildRiskyDownloadRegexes().length);
  assert.ok(rules.every((rule) => (
    rule.condition.initiatorDomains?.[0] === "strict.example" ||
    rule.condition.topDomains?.[0] === "strict.example"
  )));
});

test("risky extension matching handles query strings and encoded suffixes", () => {
  assert.equal(hasRiskyExtension("https://example.com/update.exe?token=x#y"), true);
  assert.equal(hasRiskyExtension("https://example.com/update%2EEXE?token=x"), true);
  assert.equal(hasRiskyExtension("C:\\Downloads\\payload.PS1"), true);
  assert.equal(hasRiskyExtension("https://example.com/video.mp4"), false);
});

test("pre-request download regex catches executable, script, archive, and encoded paths", () => {
  const patterns = buildRiskyDownloadRegexes().map(pattern => new RegExp(pattern, "i"));
  const matches = url => patterns.some(regex => regex.test(url));
  assert.equal(matches("https://bad.example/file.exe"), true);
  assert.equal(matches("https://bad.example/file%2Eps1?x=1"), true);
  assert.equal(matches("https://bad.example/file%252Eps1?x=1"), true);
  assert.equal(matches("https://bad.example/archive.zip#x"), true);
  assert.equal(matches("https://bad.example/video.mp4"), false);
});

test("response-header rules cover attachment filenames and dangerous MIME types", () => {
  const config = normalizeConfig({
    profiles: [createProfile("strict.example", { mode: "strict" })]
  });
  const rules = buildDynamicRules(config);
  const responseRules = rules.filter((rule) => Array.isArray(rule.condition.responseHeaders));

  assert.equal(responseRules.length, 2);
  const headers = responseRules[0].condition.responseHeaders;
  const disposition = headers.find((header) => header.header === "content-disposition");
  const contentType = headers.find((header) => header.header === "content-type");

  assert.ok(disposition.values.includes("*attachment*"));
  assert.ok(disposition.values.includes("*filename*.exe*"));
  assert.ok(contentType.values.includes("application/x-msdownload*"));
  assert.ok(contentType.values.includes("application/force-download*"));
});

test("download candidate classification treats browser, MIME, and filename signals as risky", () => {
  assert.equal(classifyDownloadCandidate({ filename: "payload.exe" }).risky, true);
  assert.equal(classifyDownloadCandidate({ mime: "application/x-msdownload" }).risky, true);
  assert.equal(classifyDownloadCandidate({ mime: "application/force-download" }).risky, true);
  assert.equal(classifyDownloadCandidate({ danger: "uncommon" }).risky, true);
  assert.equal(classifyDownloadCandidate({ filename: "movie.mp4", mime: "video/mp4", danger: "safe" }).risky, false);

  assert.equal(isDangerousMime("application/x-msdownload; charset=binary"), true);
  assert.equal(isForcedDownloadMime("application/x-download"), true);
  assert.equal(browserMarkedDownloadDangerous("safe"), false);
  assert.equal(browserMarkedDownloadDangerous("content"), true);
});

test("content-disposition patterns include every risky extension", async () => {
  const { RISKY_EXTENSIONS } = await import("../src/core/constants.js");
  const patterns = buildRiskyContentDispositionPatterns();
  for (const extension of RISKY_EXTENSIONS) {
    assert.ok(patterns.includes(`*filename*${extension}*`), `missing ${extension}`);
  }
});

test("public suffix, private tenant, IDN and exact host boundaries", async () => {
  const { publicHostname } = await import("../src/core/domain.js");
  for (const value of ["co.uk", "github.io", "localhost", "127.0.0.1", "[::1]", "192.168.2.1", "site.local", "a.com/private", "a.com:443"]) {
    assert.equal(publicHostname(value), "", value);
  }
  assert.equal(publicHostname("WWW.Bücher.de."), "www.xn--bcher-kva.de");
  assert.equal(publicHostname("example.github.io"), "example.github.io");
});

test("older nested profiles prefer enabled stricter policy and new overlaps are rejected", async () => {
  const { assertUniqueProfileDomain } = await import("../src/core/profiles.js");
  const profiles = [createProfile("video.example.com", {mode:"normal"}), createProfile("example.com")];
  assert.equal(findProfileForUrl({profiles}, "https://video.example.com").mode, "strict");
  assert.throws(() => assertUniqueProfileDomain({profiles}, "other.example.com"));
});

test("expanded resource types stay scoped to user blocked domains", () => {
  const [rule] = buildDynamicRules({profiles:[], blockedDomains:["blocked.example"]});
  for (const type of ["image","font","websocket","ping"]) assert.ok(rule.condition.resourceTypes.includes(type));
  assert.deepEqual(rule.condition.requestDomains, ["blocked.example"]);
});

test("every download filter preserves exact extension, boundary and resource coverage", () => {
  const rules = buildDynamicRules(createDefaultConfig());
  const filters = rules.filter(rule => rule.condition.regexFilter);
  const patterns = buildRiskyDownloadRegexes();
  assert.ok(patterns.length > 1);
  assert.equal(new Set(rules.map(rule => rule.id)).size, rules.length);
  for (const pattern of patterns) {
    const copies = filters.filter(rule => rule.condition.regexFilter === pattern);
    assert.equal(copies.length, 4);
    for (const { condition, priority, action } of copies) {
      assert.equal(action.type, "block");
      assert.equal(priority, condition.topDomains ? 39 : 40);
      assert.equal(condition.isUrlFilterCaseSensitive, false);
      assert.deepEqual(condition.resourceTypes, ["main_frame","sub_frame","xmlhttprequest","object","other"]);
    }
    assert.ok(RISKY_EXTENSIONS.some(extension => new RegExp(pattern, "i").test("file" + extension)));
  }
  const compiled = patterns.map(pattern => new RegExp(pattern, "i"));
  const ends = ["", "/", "?", "&", "#", ";", "%00", "%2F", "%3f", "%23", "%26", "%3b", "%5c",
    "%2500", "%252f", "%253F", "%2523", "%2526", "%253b", "%255c"];
  for (const ext of RISKY_EXTENSIONS) {
    for (const dot of [".", "%2E", "%252e"]) {
      const base = "https://fixture.test/file" + dot + ext.slice(1).toUpperCase();
      for (const end of ends) {
        assert.equal(compiled.filter(regex => regex.test(base + end)).length, 1, base + end);
      }
      for (const end of ["x", ".txt", "%20", "%25252f", ":", "-"]) {
        assert.equal(compiled.some(regex => regex.test(base + end)), RISKY_EXTENSIONS.includes(ext + end), base + end);
      }
    }
  }
});
