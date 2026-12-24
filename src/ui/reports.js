import { publicHostname } from "../core/domain.js";
import { categories, validateReport } from "../core/reports.js";

export function setupReports(hostname, send) {
  const $ = id => document.getElementById(id);
  const current = publicHostname(hostname);
  let host = current;
  let preview;
  let pending;
  let revision = 0;
  const kind = $("kind"), category = $("category"), note = $("note");
  const display = item => [item.host, item.kind, item.category, item.note].filter(Boolean).join(" · ");
  const error = e => { $("receipt").textContent = e.message; };
  const button = (id, fn) => { $(id).onclick = () => Promise.resolve().then(fn).catch(error); };
  const options = (select, values) => {
    select.replaceChildren(...values.map(value => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = value;
      return option;
    }));
  };
  function invalidate() {
    preview = null;
    $("review").hidden = true;
    $("consent").checked = false;
    $("save-report").disabled = true;
    $("receipt").textContent = "";
  }
  function updateCategories() {
    invalidate();
    options(category, categories[kind.value]);
  }
  async function refresh() {
    const token = ++revision;
    const data = await send("reports.list", {host});
    if (revision !== token) return;
    $("report-host").textContent = host || "A public website is required.";
    $("track").disabled = $("preview").disabled = !host;
    $("track").checked = data.enabled;
    $("prompts").checked = data.prompts;
    $("tier").textContent = "Local evidence · " + data.evidence.tier +
      ". Experience needs 10 focused minutes and two page changes. Playback needs five minutes including one minute of media activity.";
    pending = data.prompt;
    $("prompt").hidden = !pending;
    $("answer").textContent = "Review session · " + (pending || "");
    $("queue-count").textContent = "Pending on device · " + data.queue.length;
    $("queue").replaceChildren(...data.queue.map(item => {
      const row = document.createElement("p");
      row.textContent = [display(item), item.tier, item.id].join(" · ");
      const remove = document.createElement("button");
      remove.textContent = "Delete";
      remove.className = "button ghost small-button";
      remove.onclick = () => send("reports.delete", {id:item.id}).then(() => {
        invalidate();
        return refresh();
      }).catch(error);
      row.append(remove);
      return row;
    }));
  }
  function open(value, type) {
    host = value;
    note.value = "";
    kind.value = type;
    updateCategories();
    $("report-panel").open = true;
    $("report-panel").scrollIntoView();
    refresh().catch(error);
  }
  options(kind, Object.keys(categories));
  updateCategories();
  kind.onchange = updateCategories;
  category.onchange = note.oninput = invalidate;
  button("preview", () => {
    invalidate();
    preview = validateReport({ host, kind:kind.value, category:category.value, note:note.value });
    $("payload").textContent = display(preview) + "\nAlso saved locally with the evidence tier, date, consent version and random receipt ID.";
    $("review").hidden = false;
  });
  $("consent").onchange = () => { $("save-report").disabled = !$("consent").checked; };
  button("save-report", async () => {
    if (!preview || !$("consent").checked) return;
    const report = preview;
    invalidate();
    const {receipt} = await send("reports.save", {host, report, consent:true});
    note.value = "";
    $("receipt").textContent = ["Saved locally", receipt.host, receipt.tier, receipt.id, "Delete under Pending on device"].join(" · ");
    await refresh();
  });
  for (const id of ["track","prompts"]) {
    $(id).onchange = async () => {
      invalidate();
      try {
        await send("reports." + id, {host, enabled:$(id).checked});
      } catch (e) { error(e); }
      await refresh().catch(error);
    };
  }
  button("clear-private", async () => {
    if (!confirm("Erase all pending reports, prompt choices and activity counters?")) return;
    await send("reports.clear");
    open(current, "Report");
  });
  button("answer", () => open(pending, "Feedback"));
  button("dismiss", async () => { await send("reports.dismiss"); await refresh(); });
  refresh().catch(error);
  return {
    falsePositive(type) {
      open(current, "False Positive");
      category.value = categories["False Positive"].find(name => type.includes(name.toLowerCase())) || "Other";
    }
  };
}
