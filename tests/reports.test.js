import test from "node:test";
import assert from "node:assert/strict";
import { validateReport, eligibility, canPrompt, day } from "../src/core/reports.js";
import { reports } from "../src/background/reports.js";

function memory() {
  const data = {};
  return {
    get: async () => structuredClone(data), set: async obj => Object.assign(data,structuredClone(obj)),
    remove: async keys => { for (const key of [keys].flat()) delete data[key]; }
  };
}
global.chrome = {storage:{local:memory(),session:memory()}};
const host = "www.example.com";
const report = { host, kind:"Report", category:"Other", note:"A plain note" };
const save = { type:"reports.save", host, report, consent:true };

test("contract rejects forbidden fields, malformed hosts and sensitive note patterns", () => {
  for (const patch of [{url:host}, {events:[]}, {host:"example.com/path"}, {host:"127.0.0.1"},
    {note:"user@example.com"}, {note:"https://example.com"}, {note:"a".repeat(241)}, {kind:"constructor"},
    {category:"unknown"}, {note:"\u202eunsafe"}]) assert.throws(() => validateReport({...report, ...patch}));
});

test("consented saves serialize, deduplicate across worker restart and support deletion", async () => {
  await assert.rejects(reports({...save, consent:false}));
  const [a,b] = await Promise.all([reports(save), reports(save)]);
  assert.equal(a.receipt.id,b.receipt.id);
  const cold = await import("../src/background/reports.js?cold");
  assert.deepEqual(await cold.reports(save), a);
  await reports({type:"reports.delete", id:a.receipt.id});
  assert.equal((await reports({type:"reports.list",host})).queue.length, 0);
});

test("local evidence boundaries keep immediate reports independent of feedback", async () => {
  assert.equal(eligibility({seconds:599,moves:2}).experience,false);
  assert.equal(eligibility({seconds:600,moves:2}).experience,true);
  assert.equal(eligibility({seconds:300,media:59}).playback,false);
  assert.equal(eligibility({seconds:300,media:60}).playback,true);
  await assert.rejects(reports({...save, report:{...report,kind:"Feedback",category:"Playback worked"}}));
});

test("prompt consent, domain cooldown, global cap and dismissal pause", () => {
  const state = {enabled:true, dismissals:0, shown:[{host,at:0}]};
  assert.equal(canPrompt(state,host,29*day),false);
  assert.equal(canPrompt(state,host,30*day),true);
  assert.equal(canPrompt({...state,enabled:false},host,31*day),false);
  assert.equal(canPrompt({...state,dismissals:3},host,31*day),false);
  assert.equal(canPrompt({...state,shown:[{at:0},{at:1}]} ,host,day),false);
});

test("no counters by default, opt-in ticks require the active top frame and erase cleanly", async t => {
  t.mock.timers.enable({apis:["Date"],now:100000});
  await reports({type:"reports.clear"});
  const sender = {frameId:0, tab:{active:true,id:8}, documentId:"doc", url:"https://" + host + "/private"};
  const tick = {type:"evidence.tick", host, playing:true};
  await reports(tick,sender);
  assert.deepEqual(await chrome.storage.local.get(), {});
  await reports({type:"reports.track",host,enabled:true});
  await reports({type:"reports.prompts",enabled:true});
  await reports(tick,{...sender,frameId:1});
  assert.deepEqual(await chrome.storage.session.get(),{});
  for (let i=0; i<=40; i++) {
    t.mock.timers.tick(15000);
    await reports(tick,{...sender,documentId:String(Math.floor(i/15))});
  }
  assert.doesNotMatch(JSON.stringify(await chrome.storage.local.get()), /\/private/);
  await reports({type:"session.closed",tabId:8});
  assert.equal((await reports({type:"reports.list",host})).prompt,host);
  await reports({...save, report:{...report,kind:"Feedback",category:"Playback worked"}});
  await assert.rejects(reports({...save, report:{...report,kind:"Feedback",category:"Playback failed"}}), /30 days/);
  await reports({type:"reports.clear"});
  assert.deepEqual(await chrome.storage.local.get(),{});
  assert.deepEqual(await chrome.storage.session.get(),{});
});
