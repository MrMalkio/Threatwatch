(() => {
  if (window.__threatwatchClipboardGuardInstalled) return;
  Object.defineProperty(window, "__threatwatchClipboardGuardInstalled", { value: true });

  const CHANNEL = "__THREATWATCH_PAGE_GUARD__";
  const commandPatterns = [
    /\bpowershell(?:\.exe)?\b/i,
    /\bpwsh(?:\.exe)?\b/i,
    /\bcmd(?:\.exe)?\s*\/c\b/i,
    /\bmshta(?:\.exe)?\b/i,
    /\brundll32(?:\.exe)?\b/i,
    /\bregsvr32(?:\.exe)?\b/i,
    /\bcertutil(?:\.exe)?\b/i,
    /\bwscript(?:\.exe)?\b/i,
    /\bcscript(?:\.exe)?\b/i,
    /\binvoke-expression\b/i,
    /\biex\s*\(/i,
    /\bfrombase64string\b/i,
    /\b(?:curl|wget)\b.{0,240}\|\s*(?:bash|sh|zsh)\b/i,
    /\bencodedcommand\b/i
  ];

  function isSuspiciousClipboardText(text) {
    if (typeof text !== "string") return false;
    const sample = (text.slice(0, 5000) + " " + text.slice(-1000)).normalize("NFKC").replace(/[\u200b-\u200f\ufeff]/g, "");
    return commandPatterns.some((pattern) => pattern.test(sample));
  }

  function reportBlockedClipboard() {
    try {
      window.postMessage({
        channel: CHANNEL,
        type: "clipboard-blocked",
        payload: {}
      }, "*");
    } catch {
      // Reporting must never permit the rejected write.
    }
  }

  window.addEventListener("copy", event => {
    const data = event.clipboardData?.getData("text/plain");
    if (isSuspiciousClipboardText(data)) {
      event.clipboardData.clearData();
      event.preventDefault();
      reportBlockedClipboard();
    }
  });

  try {
    const clipboard = navigator.clipboard;
    if (!clipboard || typeof clipboard.writeText !== "function") return;

    if (typeof clipboard.write === "function") {
      const write = clipboard.write.bind(clipboard);
      try {
        Object.defineProperty(clipboard, "write", {
          async value(items) {
            const list = Array.from(items);
            let suspicious = list.length > 8;
            for (const item of list.slice(0, 8)) {
              if (!item.types.includes("text/plain") && !navigator.userActivation?.isActive) suspicious = true;
              for (const type of ["text/plain", "text/html"]) {
                if (!item.types.includes(type)) continue;
                const blob = await item.getType(type);
                if (blob.size > 65536 || isSuspiciousClipboardText(await blob.text())) suspicious = true;
              }
            }
            if (!suspicious) return write(list);
            reportBlockedClipboard();
            throw new DOMException("Blocked by Threatwatch", "NotAllowedError");
          }
        });
      } catch {
        // Continue installing the text guard on immutable implementations.
      }
    }
    const nativeWriteText = clipboard.writeText.bind(clipboard);
    const guardedWriteText = (text) => {
      if (!isSuspiciousClipboardText(text)) return nativeWriteText(text);
      reportBlockedClipboard();
      return Promise.reject(new DOMException("Blocked by Threatwatch", "NotAllowedError"));
    };

    try {
      Object.defineProperty(clipboard, "writeText", {
        value: guardedWriteText,
        configurable: false,
        writable: false
      });
    } catch {
      try {
        clipboard.writeText = guardedWriteText;
      } catch {
        // Some browser builds expose an immutable clipboard object.
      }
    }
  } catch {
    // Clipboard access itself may throw in a restricted frame.
  }
})();
