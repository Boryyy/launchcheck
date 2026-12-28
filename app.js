import { diagnostics, wireReport } from "./report.js";
let latestHtml = {};
const $ = (id) => document.getElementById(id);
$("help").onclick = () => $("guide").showModal();
$("close").onclick = () => $("guide").close();
const esc = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const labels = ["Performance", "Accessibility", "Best practices", "SEO"];
const metrics = [
  "First Contentful Paint",
  "Largest Contentful Paint",
  "Total Blocking Time",
  "Cumulative Layout Shift",
  "Speed Index",
];
const date = (r) => new Date(r.date).toLocaleString();
let saved = JSON.parse(localStorage.getItem("audits") || "[]");
function setScope() {
  const site = $("scope").value === "site";
  $("limitLabel").hidden = $("crawlOptions").hidden = !site;
  $("limit").disabled = !site;
  $("routes").hidden = !site;
  $("estimate").textContent = $("deep").checked
    ? "Each page uses your device and run settings. Large sites can take hours."
    : "Every page gets SEO and link checks. Only the starting page runs Lighthouse.";
}
$("scope").onchange = $("deep").onchange = setScope;
setScope();
let controller;
function historyList() {
  $("clear").hidden = !saved.length;
  $("history").innerHTML = saved.length
    ? saved
        .map(
          (r, i) =>
            `<button class="entry" data-id="${i}"><strong>${esc(r.local)}</strong><span>${esc(date(r))} · ${Object.entries(
              r.results,
            )
              .map(([d, v]) => d + " " + v.scores[0])
              .join(" / ")} →</span></button>`,
        )
        .join("")
    : '<div class="empty"><strong>No audits yet</strong>Run an audit or try the sample site. Your last 10 reports will appear here.</div>';
}
historyList();
$("clear").onclick = () => {
  localStorage.removeItem("audits");
  latestHtml = {};
  saved = [];
  historyList();
  $("report").hidden = true;
  $("setup").hidden = false;
};
$("history").onclick = (e) => {
  const r = saved[e.target.closest("button")?.dataset.id];
  if (!r) return;
  $("local").value =
    r.origin === "https://sample.test" &&
    r.local.startsWith("http://127.0.0.1:")
      ? $("demo").dataset.url
      : r.local;
  $("domain").value = new URL(r.origin).hostname;
  $("scope").value = r.site ? "site" : "single";
  $("deep").checked = !!r.deep;
  $("signedIn").checked = false;
  $("paths").value = (r.journeys || [])
    .map((j) => [j.path, ...j.steps].join(" | "))
    .join("\n");
  $("waitMs").value = r.waitMs || 0;
  $("limit").value = r.limit || 100;
  setScope();
  $("threshold").value = r.threshold;
  $("runs").value = r.runs;
  $("audit").elements.device.value = r.device;
  $("forward").checked = r.forward;
  $("external").checked = r.external;
  show(r);
};
$("demo").onclick = () => {
  $("local").value = $("demo").dataset.url;
  $("domain").value = "sample.test";
  $("runs").value = "1";
  $("external").checked = false;
  $("signedIn").checked = false;
  $("paths").value = "";
  $("waitMs").value = 0;
  $("audit").requestSubmit();
};
async function request(path, data, signal) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
    signal,
  });
  if (!response.ok) throw Error("Request failed · " + response.status);
  let buffer = "";
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  while (true) {
    const { done, value: chunk } = await reader.read();
    if (done) break;
    buffer += chunk;
    if (!chunk.includes("\n")) continue;
    let lines = buffer.split("\n");
    buffer = lines.pop();
    for (const line of lines) {
      const item = JSON.parse(line);
      if (item.error) throw Error(item.error);
      if (item.login) {
        const btn = $("resume");
        btn.hidden = false;
        btn.onclick = async () => {
          btn.disabled = true;
          try {
            await request("/resume", {}, signal);
            btn.hidden = true;
          } catch (e) {
            $("progress").textContent = e.message;
            btn.disabled = false;
          }
        };
        btn.scrollIntoView({ block: "center" });
      }
      if (item.message) $("progress").textContent = item.message;
      else return item.report || item.google;
    }
  }
  throw Error("No report received.");
}
$("audit").onsubmit = async (e) => {
  e.preventDefault();
  if (controller) return;
  controller = new AbortController();
  $("run").disabled = $("demo").disabled = true;
  $("report").hidden = true;
  $("setup").hidden = false;
  $("status").innerHTML =
    '<div class="spread pending"><strong id="progress">Starting Chrome…</strong><button id="resume" hidden>Continue</button><button id="cancel">Cancel</button></div>';
  $("cancel").onclick = () => controller.abort();
  const threshold = Number($("threshold").value);
  try {
    const r = await request(
      "/audit",
      {
        local: $("local").value.trim(),
        domain: $("domain").value.trim(),
        runs: Number($("runs").value),
        signedIn: $("signedIn").checked,
        paths: $("paths").value,
        waitMs: Number($("waitMs").value),
        site: $("scope").value === "site",
        deep: $("deep").checked,
        limit: Number($("limit").value) || 100,
        device: $("audit").elements.device.value,
        external: $("external").checked,
        forward: $("forward").checked,
      },
      controller.signal,
    );
    latestHtml = { date: r.date };
    for (const [device, result] of Object.entries(r.results)) {
      latestHtml[device] = result.html;
      delete result.html;
    }
    r.threshold = threshold;
    if (!r.signedIn) saved = [r, ...saved].slice(0, 10);
    $("status").textContent = "";
    try {
      if (!r.signedIn) localStorage.setItem("audits", JSON.stringify(saved));
    } catch {
      $("status").textContent = "History storage full. Download your report.";
    }
    historyList();
    show(r);
  } catch (err) {
    $("status").textContent = controller.signal.aborted
      ? "Audit cancelled."
      : err.message;
  } finally {
    controller = null;
    $("run").disabled = $("demo").disabled = false;
  }
};
function show(r, device = Object.keys(r.results)[0], scroll = true) {
  const box = $("report"),
    a = r.results[device];
  const partial = r.siteReport?.remaining > 0;
  const failed =
    r.siteReport?.pages.some((p) =>
      Object.values(p.scores || {}).some(
        (s) => s[0] == null || s[0] < r.threshold,
      ),
    ) ||
    r.checks.some((c) => c.state === "fail") ||
    Object.values(r.results).some(
      (v) => v.scores[0] == null || v.scores[0] < r.threshold,
    );
  box.hidden = false;
  $("setup").hidden = true;
  box.innerHTML = `<div class="spread tools"><button id="back">← Edit audit</button><div class="tools">${latestHtml.date === r.date && latestHtml[device] ? `<button id="full">↓ HTML · ${device}</button>` : ""}<button id="export">↓ JSON</button></div></div>
  <div class="spread reportHead"><div><h1>${esc(r.url.replace(/^https?:\/\//, ""))}</h1><p>${esc(date(r))} · <span class="${failed ? "fail" : partial ? "warn" : "pass"}">${failed ? "Below release criteria" : partial ? "Page limit reached" : "Meets configured thresholds"}</span></p></div>
  <div class="controls">${Object.keys(r.results)
    .map(
      (d) =>
        `<button data-device="${d}" aria-pressed="${d === device}">${d}</button>`,
    )
    .join("")}</div></div>
<div class="scores">${a.scores.map((s, i) => `<div><strong class="${s == null ? "info" : s >= 90 ? "pass" : s >= 50 ? "warn" : "fail"}"><svg aria-hidden="true" viewBox="0 0 88 88" fill="none" stroke="currentColor" stroke-width="6"><circle cx="44" cy="44" r="39" opacity=".12"/><circle cx="44" cy="44" r="39" pathLength="100" stroke-dasharray="${Number(s) || 0} 100" stroke-linecap="round"/></svg>${s ?? "—"}</strong>${labels[i]}</div>`).join("")}</div>
  ${r.signedIn ? "<p>Temporary signed-in session · This report is not saved in history. Check the final URL and page title to confirm access.</p>" : ""}
  ${(a.warnings || []).map((w) => `<p class="warn">${esc(w)}</p>`).join("")}
  ${diagnostics(a, r, metrics)}
  <details><summary>Compare with Google PageSpeed</summary><p>Only the public URL entered below goes to Google when you click Compare. Use a deployed preview or live site.</p>
  <input id="live" aria-label="Public URL" placeholder="https://www.example.com/"><button id="compare">Compare ${device}</button><div id="comparison"></div></details>`;
  wireReport(box, a, r);
  $("back").onclick = () => {
    box.hidden = true;
    $("setup").hidden = false;
    window.scrollTo(0, 0);
    $("local").focus();
  };
  box
    .querySelectorAll("[data-device]")
    .forEach((b) => (b.onclick = () => show(r, b.dataset.device, false)));
  if (r.siteReport) {
    const pagesTab = box.querySelector('[data-tab="5"]');
    pagesTab.parentNode.prepend(pagesTab);
    pagesTab.textContent = "Pages (" + r.siteReport.pages.length + ")";
    pagesTab.click();
    box.querySelectorAll("[data-audit]").forEach(
      (b) =>
        (b.onclick = () => {
          const p = r.siteReport.pages[Number(b.dataset.audit)];
          $("local").value =
            new URL(
              $("local").value.includes("://") ? $("local").value : r.local,
            ).origin + p.url.slice(r.origin.length);
          $("scope").value = "single";
          setScope();
          $("back").click();
        }),
    );
  }
  if ($("full"))
    $("full").onclick = () => {
      const link = document.createElement("a");
      link.href = URL.createObjectURL(
        new Blob([latestHtml[device]], { type: "text/html" }),
      );
      link.download = "launchcheck-" + device + ".html";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 5000);
    };
  $("export").onclick = () => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(r, null, 2)], { type: "application/json" }),
    );
    link.download = "launchcheck.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 5000);
  };
  $("compare").onclick = async (e) => {
    const button = e.target,
      out = $("comparison");
    button.disabled = true;
    out.textContent = "Waiting for Google…";
    try {
      const google = await request("/compare", {
        url: $("live").value,
        device,
      });
      out.innerHTML =
        "<p>Local / Google · Lighthouse " +
        esc(a.version) +
        " / " +
        esc(google.version) +
        "</p>" +
        [...labels, ...metrics]
          .map(
            (m, i) =>
              `<div class="spread metric">${m}<strong>${esc([...a.scores, ...a.values][i])} / ${esc([...google.scores, ...google.values][i])}</strong></div>`,
          )
          .join("");
    } catch (e) {
      out.textContent = e.message;
    } finally {
      button.disabled = false;
    }
  };
  if (scroll) window.scrollTo(0, 0);
}
