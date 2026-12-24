import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const sharedDownloadPolicySource = fs.readFileSync("src/shared/download-policy-data.js", "utf8");
const pageGuardSource = fs.readFileSync("src/page-guard.js", "utf8");
const downloadGuardSource = fs.readFileSync("src/download-guard.js", "utf8");
const contentBridgeSource = fs.readFileSync("src/content-bridge.js", "utf8");

test("page guard blocks blank popup variants, non-web protocols, and risky web targets", () => {
  const nativeCalls = [];
  const reports = [];
  const windowObject = {
    open: (...args) => {
      nativeCalls.push(args);
      return { opened: true };
    },
    postMessage: (message) => reports.push(message)
  };

  const context = vm.createContext({
    window: windowObject,
    location: { href: "https://protected.example/path" },
    URL,
    Object,
    String,
    decodeURIComponent
  });
  vm.runInContext(sharedDownloadPolicySource, context);
  vm.runInContext(pageGuardSource, context);

  assert.equal(windowObject.open(), null);
  assert.equal(windowObject.open("about:blank#x"), null);
  assert.equal(windowObject.open("ABOUT:blank?x"), null);
  assert.equal(windowObject.open("about:srcdoc#x"), null);
  assert.equal(windowObject.open("mailto:test@example.com"), null);
  assert.equal(windowObject.open("tel:+15555555555"), null);
  assert.equal(windowObject.open("javascript:alert(1)"), null);
  assert.equal(windowObject.open("custom-protocol:value"), null);
  assert.equal(windowObject.open("https://outside.example/payload%2EEXE?token=x"), null);

  const allowed = windowObject.open("https://outside.example/path");
  assert.deepEqual(allowed, { opened: true });
  assert.equal(nativeCalls.length, 1);
  assert.ok(reports.some((entry) => entry.type === "dangerous-download"));
});

test("download guard blocks declarative, programmatic, and picker save attempts before native APIs run", async () => {
  const reports = [];
  const listeners = new Map();
  let nativeAnchorClicks = 0;
  let nativeFormSubmits = 0;
  let nativePickerCalls = 0;
  let nativeWritableCalls = 0;
  let nativeExecCalls = 0;

  class FakeAnchor {
    constructor(href, download = false) {
      this.href = href;
      this.tagName = "A";
      this.download = "";
      this.attributes = new Set(download ? ["download"] : []);
    }

    hasAttribute(name) {
      return this.attributes.has(name);
    }

    getAttribute(name) {
      if (name === "href") return this.href;
      if (name === "download" && this.attributes.has(name)) return "";
      return null;
    }

    click() {
      nativeAnchorClicks += 1;
      return "native-click";
    }
  }

  class FakeFileHandle {
    constructor(name = "payload.bin") {
      this.name = name;
    }

    createWritable() {
      nativeWritableCalls += 1;
      return Promise.resolve({});
    }
  }

  class FakeForm {
    constructor(action) {
      this.action = action;
      this.tagName = "FORM";
    }

    getAttribute(name) {
      return name === "action" ? this.action : null;
    }

    submit() {
      nativeFormSubmits += 1;
      return "native-submit";
    }

    requestSubmit() {
      nativeFormSubmits += 1;
      return "native-request-submit";
    }
  }

  const documentObject = {
    addEventListener: (type, listener) => listeners.set(type, listener),
    execCommand: () => {
      nativeExecCalls += 1;
      return true;
    }
  };

  const navigatorObject = {};
  const windowObject = {
    postMessage: (message) => reports.push(message),
    showSaveFilePicker: () => {
      nativePickerCalls += 1;
      return Promise.resolve({});
    },
    showDirectoryPicker: () => {
      nativePickerCalls += 1;
      return Promise.resolve({});
    }
  };

  const context = vm.createContext({
    window: windowObject,
    document: documentObject,
    navigator: navigatorObject,
    location: { href: "https://protected.example/path" },
    HTMLAnchorElement: FakeAnchor,
    HTMLFormElement: FakeForm,
    FileSystemFileHandle: FakeFileHandle,
    URL,
    Object,
    String,
    Promise,
    DOMException,
    decodeURIComponent,
    setTimeout
  });

  vm.runInContext(sharedDownloadPolicySource, context);
  vm.runInContext(downloadGuardSource, context);

  const declarativeDownload = new FakeAnchor("https://cdn.example/movie.mp4", true);
  assert.equal(declarativeDownload.click(), undefined);

  const riskyDownload = new FakeAnchor("https://cdn.example/update.exe", false);
  assert.equal(riskyDownload.click(), undefined);

  const safeNavigation = new FakeAnchor("https://cdn.example/watch", false);
  assert.equal(safeNavigation.click(), "native-click");

  const riskyForm = new FakeForm("https://cdn.example/payload.msi");
  assert.equal(riskyForm.submit(), undefined);

  await assert.rejects(windowObject.showSaveFilePicker(), /Blocked by Threatwatch/);
  await assert.rejects(windowObject.showDirectoryPicker(), /Blocked by Threatwatch/);
  await assert.rejects(new FakeFileHandle().createWritable(), /Blocked by Threatwatch/);
  assert.equal(documentObject.execCommand("SaveAs"), false);

  assert.equal(nativeAnchorClicks, 1);
  assert.equal(nativeFormSubmits, 0);
  assert.equal(nativePickerCalls, 0);
  assert.equal(nativeWritableCalls, 0);
  assert.equal(nativeExecCalls, 0);
  assert.ok(reports.filter((entry) => entry.type === "dangerous-download").length >= 4);
});

test("ClickFix warning state does not stop future scans", () => {
  const queueFunction = contentBridgeSource.match(/function queueScan\(\) \{[\s\S]*?\n  \}/)?.[0] || "";
  assert.ok(queueFunction);
  assert.doesNotMatch(queueFunction, /clickFixWarningShown/);
});

test("already-neutralized overlays continue the loop", () => {
  assert.match(
    contentBridgeSource,
    /if \(element\.dataset\?\.threatwatchNeutralized && element\.style\.pointerEvents === "none"\) continue;/
  );
  assert.doesNotMatch(
    contentBridgeSource,
    /if \(element\.dataset\?\.threatwatchNeutralized\) return;/
  );
});

test("content bridge shows a local notice for blocked downloads", () => {
  assert.match(contentBridgeSource, /download-blocked-notice/);
  assert.match(contentBridgeSource, /Threatwatch stopped a download action/);
});

test("clipboard text, items and copy signals reveal no clipboard contents", async () => {
  const reports = [], writes = [];
  const clipboard = { writeText: async t => writes.push(t), write: async list => writes.push(list) };
  let copy;
  const window = {postMessage: msg => reports.push(msg), addEventListener: (_, f) => { copy = f; }};
  vm.runInNewContext(fs.readFileSync("src/clipboard-guard.js", "utf8"), {
    window, navigator:{clipboard}, DOMException
  });
  const sample = "Power\u200bShell placeholder";
  const item = text => ({types:["text/plain"], getType:async () => new Blob([text])});
  await clipboard.writeText("normal");
  await clipboard.write([item("ordinary")]);
  await assert.rejects(clipboard.writeText(sample));
  await assert.rejects(clipboard.write([item(sample)]));
  let prevented = false;
  copy({clipboardData:{getData:() => sample, clearData() {}}, preventDefault(){ prevented = true; }});
  assert.ok(prevented);
  assert.equal(writes.length, 2);
  assert.equal(reports.length, 3);
  assert.doesNotMatch(JSON.stringify(reports), /placeholder/);
});

test("page signals cannot assert a browser cancellation", async () => {
  const { normalizeEvent } = await import("../src/background/events.js");
  const event = normalizeEvent({type:"dangerous-download", action:"cancelled", sourceLayer:"page-unverified"});
  assert.equal(event.action, "reported");
  assert.match(event.detail, /Unverified/);
});

test("overlay override is top-document local, single use, undoable and short-lived", async () => {
  for (const end of ["timeout","click","undo"]) {
    const handlers = {};
    const window = { addEventListener() {}, innerWidth:800, innerHeight:600 };
    window.top = window;
    const document = { addEventListener(name, fn) {handlers[name]=fn;}, documentElement:{} };
    const popup = "chrome-extension://unit/src/ui/popup.html";
    const runtime = {
      getURL: () => popup,
      sendMessage: async msg => msg.type === "bridge-init"
        ? {ok:true,active:true,profile:{},policy:{scanOverlays:true}} : {event:{id:"unique"}},
      onMessage:{addListener(fn){handlers.message=fn;}}
    };
    const style = {
      pointerEvents:"auto", getPropertyValue() {return this.pointerEvents;},
      getPropertyPriority:() => "", setProperty(_, value){this.pointerEvents=value;}
    };
    const element = { nodeType:1, dataset:{}, isConnected:true, style, closest:()=>null,
      getBoundingClientRect:()=>({width:800,height:600}) };
    vm.runInNewContext(contentBridgeSource,{
      chrome:{runtime}, window, document, MutationObserver:class { observe() {} },
      getComputedStyle:()=>({...style,position:"fixed",zIndex:"999",opacity:"0.01"}),
      clearTimeout(){}, setTimeout(fn,ms){if(ms===10000) handlers.expire=fn;}
    });
    await new Promise(resolve=>setImmediate(resolve));
    const click = {isTrusted:true,composedPath:()=>[element],preventDefault(){},stopPropagation(){},stopImmediatePropagation(){}};
    handlers.click(click);
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(style.pointerEvents,"none");
    const allow = (id, undo = false) => {
      let response;
      handlers.message({type:"overlay-once",id,undo},{url:popup},r=>{response=r;});
      return response.ok;
    };
    assert.equal(allow("wrong"),false);
    assert.ok(allow("unique"));
    assert.equal(style.pointerEvents,"auto");
    assert.equal(allow("unique"),false);
    if (end === "click") handlers.click(click);
    if (end === "timeout") handlers.expire();
    if (end === "undo") assert.ok(allow("unique",true));
    assert.equal(style.pointerEvents,"none");
    assert.equal(allow("unique"),false);
  }
});
