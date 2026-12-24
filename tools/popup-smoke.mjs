// Run with NODE_PATH set to an isolated jsdom 26.1.0 installation.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const { JSDOM } = createRequire(import.meta.url)("jsdom");
const dom = new JSDOM(readFileSync("src/ui/popup.html", "utf8"));
global.document = dom.window.document;
dom.window.HTMLElement.prototype.scrollIntoView = () => {};
const hook = () => ({ addListener(fn) { this.run = fn; } });
const memory = {};
const area = {
  setAccessLevel: async () => {},
  get: async () => structuredClone(memory),
  set: async obj => Object.assign(memory, structuredClone(obj)),
  remove: async name => delete memory[name]
};
const tab = { id:1, active:true, url:"https://www.example.com/private?q=hidden" };
let scripts = [];
const runtime = {
  onMessage:hook(), onInstalled:hook(), onStartup:hook(),
  getURL: path => "chrome-extension://unit/" + path,
  sendMessage: msg => new Promise(resolve => runtime.onMessage.run(msg, {url:runtime.getURL("src/ui/popup.html")}, resolve))
};
const setting = { set:async () => {}, clear:async () => {} };
global.chrome = {
  runtime,
  tabs:{query:async () => [tab], onRemoved:hook()},
  webNavigation:{onCommitted:hook(), onBeforeNavigate:hook(), onErrorOccurred:hook(), onCreatedNavigationTarget:hook()},
  downloads:{onCreated:hook(), onDeterminingFilename:hook()},
  storage:{local:area, session:area, onChanged:hook()},
  contentSettings:{notifications:setting,popups:setting,automaticDownloads:setting},
  scripting:{unregisterContentScripts:async ({ids}) => { scripts = scripts.filter(s => !ids.includes(s.id)); }, getRegisteredContentScripts:async () => scripts, registerContentScripts:async items => scripts.push(...items)},
  declarativeNetRequest:{isRegexSupported:async () => ({isSupported:true}), getDynamicRules:async () => [], updateDynamicRules:async () => {}}
};
await import("../src/background.js");
await import("../src/ui/popup.js");
const tick = () => new Promise(resolve => setImmediate(resolve));
const $ = id => document.getElementById(id);
await tick();
assert.equal($("health").textContent, "healthy", $("message").textContent);
assert.equal($("report-host").textContent, "www.example.com");
$("report-panel").open = true;
for (const type of ["Report","Suggest Site","False Positive","Feature Request"]) {
  $("kind").value = type;
  $("kind").onchange();
  $("preview").click();
  await tick();
  assert.ok($("payload").textContent.includes(type));
  assert.ok($("save-report").disabled);
  $("consent").click();
  $("note").oninput();
  assert.ok($("save-report").disabled);
  $("preview").click();
  await tick();
  $("consent").click();
  $("save-report").click();
  await tick();
  assert.match($("receipt").textContent, /Saved locally/);
}
assert.equal($("queue").childElementCount, 4);
assert.doesNotMatch(JSON.stringify(memory), /private\?q|hidden/);
$("queue").querySelector("button").click();
await tick();
assert.equal($("queue").childElementCount, 3);
$("protect").click();
await tick();
assert.equal($("profile-state").textContent, "Configured", $("message").textContent);
console.log("Popup and background mock passed, four report flows, deletion and protection");

// Exercise the options document against the same mocked extension worker.
const options = new JSDOM(readFileSync("src/ui/options.html", "utf8"));
global.document = options.window.document;
global.Node = options.window.Node;
runtime.sendMessage = msg => new Promise(resolve =>
  runtime.onMessage.run(msg, {url:runtime.getURL("src/ui/options.html")}, resolve));
const {config} = await runtime.sendMessage({type:"state.get"});
const [paused, removed] = config.profiles;
assert.ok((await runtime.sendMessage({type:"profile.update",profileId:paused.id,patch:{enabled:false}})).ok);
assert.ok((await runtime.sendMessage({type:"profile.delete",profileId:removed.id})).ok);
await import("../src/ui/options.js");
await tick();
const buttons = () => [...$("presets").querySelectorAll("button")];
assert.match($("presets").textContent,/unverified/);
assert.equal($("presets").querySelectorAll("a").length,0);
assert.equal(buttons()[0].disabled,true);
assert.equal(buttons()[1].disabled,false);
buttons()[1].click();
await tick();
const result = await runtime.sendMessage({type:"state.get"});
assert.equal(result.config.profiles.find(p => p.id === paused.id).enabled,false);
assert.equal(result.config.profiles.filter(p => p.domain === removed.domain).length,1);
assert.ok(buttons().every(button => button.disabled));
console.log("Options preset Add, paused state and duplicate prevention passed");
