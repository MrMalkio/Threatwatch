import assert from "node:assert/strict";
import { buildDynamicRules } from "../src/core/rules.js";
import { createDefaultConfig, createProfile } from "../src/core/profiles.js";
import { readFile, readdir, mkdtemp, copyFile, cp } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const { chromium } = createRequire(import.meta.url)("playwright");
const root = await mkdtemp(join(tmpdir(), "tw-smoke-"));
const downloads = await mkdtemp(join(tmpdir(), "tw-downloads-"));
await copyFile("manifest.json", join(root, "manifest.json"));
await cp("src", join(root, "src"), { recursive:true });

const watched = "watch.example.com";
const ordinary = "control.example.com";
const payload = "Harmless text fixture";
const hits = [];
const server = createServer((req, res) => {
  const host = req.headers.host.split(":")[0];
  if (![watched, ordinary].includes(host)) return res.writeHead(403).end();
  hits.push(host + req.url);
  if (req.url === "/sample.txt") return res.writeHead(200, {"Content-Type":"text/plain"}).end(payload);
  res.writeHead(200, {"Content-Type":"text/html"}).end(
    '<a download="sample.txt" href="/sample.txt">Save text</a> ' +
    `<a id="exit" href="http://${ordinary}:${server.address().port}/exit">Exit</a>`
  );
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const origin = host => `http://${host}:${server.address().port}`;
let context;
try {
  context = await chromium.launchPersistentContext("", {
    channel:"chromium", chromiumSandbox:true, acceptDownloads:true, downloadsPath:downloads,
    args:[
      `--disable-extensions-except=${root}`, `--load-extension=${root}`,
      `--host-resolver-rules=MAP ${watched} 127.0.0.1, MAP ${ordinary} 127.0.0.1, MAP * ~NOTFOUND`
    ]
  });
  context.setDefaultTimeout(10000);
  const session = await context.newCDPSession(context.pages()[0]);
  const command = await session.send("Browser.getBrowserCommandLine");
  assert.ok(!command.arguments.some(arg => /^--(no-sandbox|disable-web-security|disable-setuid-sandbox)/.test(arg)));
  console.log("Sandbox-enabled launch", (await session.send("Browser.getVersion")).product);
  const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
  const expected = createDefaultConfig();
  expected.profiles.push(createProfile(watched, {mode:"strict"}));
  const emitted = buildDynamicRules(expected).filter(rule => rule.condition.regexFilter);
  assert.ok(emitted.length > 0);
  const unsupported = await worker.evaluate(async rules => {
    const failures = [];
    for (const { id, condition } of rules) {
      const result = await chrome.declarativeNetRequest.isRegexSupported({
        regex:condition.regexFilter, isCaseSensitive:condition.isUrlFilterCaseSensitive, requireCapturing:false
      });
      if (!result.isSupported) failures.push({id, reason:result.reason});
    }
    return failures;
  }, emitted);
  assert.deepEqual(unsupported, []);
  console.log("Chrome validated all", emitted.length, "emitted regex rules");
  const site = context.pages()[0];
  await site.goto(origin(watched) + "/private?fixture=1");
  await site.bringToFront();

  // Open the actual extension document in an inactive tab to keep the fixture selected.
  const popupReady = context.waitForEvent("page");
  await worker.evaluate(async () => {
    await chrome.tabs.create({active:false, url:chrome.runtime.getURL("src/ui/popup.html")});
  });
  const popup = await popupReady;
  await popup.waitForFunction(host => document.querySelector("#report-host")?.textContent === host, watched);
  await popup.click("#report-panel > summary");
  await popup.click("#preview");
  assert.ok(await popup.isDisabled("#save-report"));
  await popup.check("#consent");
  await popup.click("#save-report");
  await popup.waitForFunction(() => document.querySelector("#receipt").textContent.includes("Saved locally"));
  const queue = await worker.evaluate(async () => (await chrome.storage.local.get("threatwatch.private.v1"))["threatwatch.private.v1"].queue);
  assert.equal(queue.length,1);
  assert.equal(queue[0].host,watched);
  assert.doesNotMatch(JSON.stringify(queue), /private|fixture=1/);
  await popup.click("#queue-count");
  await popup.click("#queue button");
  await popup.waitForFunction(() => !document.querySelector("#queue").childElementCount);
  console.log("Native report preview, consent, receipt and delete passed");

  await site.bringToFront();
  await popup.click("#protect");
  await popup.waitForFunction(() => document.querySelector("#profile-state").textContent === "Configured" ||
    document.querySelector("#message").textContent);
  assert.equal(await popup.textContent("#message"), "");
  const health = await popup.textContent("#health");
  console.log("Rule sync", health);
  const installed = await worker.evaluate(() => chrome.declarativeNetRequest.getDynamicRules());
  const patterns = rules => rules.filter(rule => rule.condition.regexFilter)
    .map(rule => [rule.id, rule.condition.regexFilter]).sort((a,b) => a[0]-b[0]);
  assert.deepEqual(patterns(installed), patterns(emitted));
  console.log("Activated regex rules match candidate");
  await site.reload();
  const control = await context.newPage();
  await control.goto(origin(ordinary));
  const protectedItems = [];
  site.on("download", item => protectedItems.push(item));
  const [download] = await Promise.all([
    control.waitForEvent("download"), control.click("a[download]"), site.click("a[download]")
  ]);
  assert.equal(await readFile(await download.path(),"utf8"), payload);
  await delay(1000);
  assert.equal(protectedItems.length,0);
  assert.ok(!hits.includes(watched + "/sample.txt"));
  assert.equal((await readdir(downloads)).length,1);
  console.log("Ordinary text saved, protected link made no request and produced no file");

  await site.click("#exit");
  await delay(1000);
  assert.equal(new URL(site.url()).hostname,watched);
  assert.ok(!hits.includes(ordinary + "/exit"));
  const events = await worker.evaluate(async () => (await chrome.storage.local.get("threatwatch.events.v1"))["threatwatch.events.v1"].items);
  assert.ok(events.some(e => e.type === "external-navigation" && e.action === "blocked" &&
    e.sourceLayer === "content" && e.sourceUrl === origin(watched) && e.targetUrl === origin(ordinary)));
  assert.ok(events.every(e => e.sourceLayer !== "navigation" || e.action !== "blocked"));
  assert.ok(events.every(e => e.sourceLayer !== "page-unverified" || e.action === "reported"));
  assert.doesNotMatch(JSON.stringify(events), /private|fixture=1/);
  console.log("External click stopped, event action, provenance and origin redaction passed");
  assert.equal(health, "healthy");
} finally {
  await context?.close();
  server.close();
}
