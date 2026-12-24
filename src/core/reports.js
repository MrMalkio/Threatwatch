import { publicHostname } from "./domain.js";

export const categories = Object.freeze({
  "Report": ["Redirect or popunder", "Fake verification", "Notification abuse", "Suspicious download",
    "Clipboard or command", "External app launch", "Broken player", "Excessive ads", "Login or payment scam",
    "Unreachable", "Changed destination", "Other"],
  "Suggest Site": ["Review this hostname"],
  "False Positive": ["Navigation", "Popup", "Protocol", "Clipboard", "Overlay", "Download", "Other"],
  "Feature Request": ["Protection", "Accessibility", "Reporting", "Other"],
  "Feedback": ["Playback worked", "Playback failed", "Good experience", "Mixed experience", "Bad experience"]
});

export function validateReport(input) {
  const { host, kind, category, note } = input;
  if (Object.keys(input).sort().join() !== "category,host,kind,note" ||
      !host || host !== publicHostname(host) || !Object.hasOwn(categories, kind) ||
      !categories[kind].includes(category)) throw Error("Choose an exact public hostname and category.");
  if (typeof note !== "string" || note.length > 240 ||
      /[\p{C}\\/@:#?=&%]|\w\.\w|\d{7}|[\w-]{32}/u.test(note.normalize("NFKC"))) {
    throw Error("Use up to 240 plain characters. Remove links, addresses, IDs and private details.");
  }
  return {host, kind, category, note: note.trim()};
}

export const day = 86400000;
export const thresholds = Object.freeze({ visit:60, engaged:300, experience:600, cooldown:30 * day });
export function eligibility({ seconds = 0, visits = 0, moves = 0, media = 0 } = {}) {
  const engaged = seconds >= thresholds.engaged && (moves >= 2 || media >= 60);
  const playback = seconds >= thresholds.engaged && media >= 60;
  const tier = playback ? "Playback-likely" : engaged && visits >= 2 ? "Repeat use" :
    engaged ? "Engaged" : seconds >= thresholds.visit ? "Visited" : "Submitted";
  return { tier, availability: engaged || visits >= 2, experience: seconds >= thresholds.experience && moves >= 2, playback };
}

export function canPrompt(settings, host, now) {
  return settings.enabled === true && settings.dismissals < 3 &&
    settings.shown.filter(row => now - row.at < 7 * day).length < 2 &&
    !settings.shown.some(row => row.host === host && now - row.at < thresholds.cooldown);
}
