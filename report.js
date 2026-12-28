import { guidance } from "./advice.js";
const labels = ["Performance", "Accessibility", "Best practices", "SEO"];
const esc = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const docs = (text) =>
  esc(text).replace(
    /\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener noreferrer">$1 ↗</a>',
  );
const bytes = (n) =>
  n >= 1048576
    ? (n / 1048576).toFixed(2) + " MiB"
    : n >= 1024
      ? (n / 1024).toFixed(1) + " KiB"
      : Math.round(n) + " B";
const savings = (ms, b) =>
  [ms > 0 ? Math.round(ms) + " ms" : "", b > 0 ? bytes(b) : ""]
    .filter(Boolean)
    .join(" · ");
const kind = (c) =>
  /^(llms|GPT|OAI|Claude|Perplexity|Google-Extended)/.test(c.title)
    ? "AI crawlers"
    : /directory|document root|security|debug|policy|options|apache/i.test(
          c.title,
        )
      ? "Server"
      : "SEO";
const status = { fail: "Failed", warn: "Review", info: "Info", pass: "Passed" };
function detail(f, r) {
  const [place, action, verify, example] =
    guidance[f.id] || guidance[f.title] || [];
  const page = new URL(r.url);
  page.hash = "";
  let code =
    f.title === "Canonical URL"
      ? '<link rel="canonical" href="' + page.href + '">'
      : example;
  if (f.title === "Social previews") {
    const values = {
      "og:title":
        r.checks.find((c) => c.title === "Page title" && c.state === "pass")
          ?.detail || "Page title",
      "og:description":
        r.checks.find(
          (c) => c.title === "Meta description" && c.state === "pass",
        )?.detail || "Describe this page",
      "og:image": page.origin + "/share.jpg",
      "og:url": page.href,
    };
    code = Object.entries(values)
      .filter(([k]) => f.detail.includes(k))
      .map(
        ([key, value]) =>
          '<meta property="' + key + '" content="' + esc(value) + '">',
      )
      .join("\n");
  }
  const saving = savings(f.savingsMs, f.savingsBytes);
  const samples = (f.evidence || [])
    .map(
      (e) =>
        `<div class="evidence"><code>${esc(e.target)}</code>${e.snippet ? `<pre>${esc(e.snippet)}</pre>` : ""}${esc(e.reason)}${e.ms || e.bytes ? " · Save " + savings(e.ms, e.bytes) : ""}</div>`,
    )
    .join("");
  return `<div class="kicker">${esc(f.group)} / ${esc(place || f.id || "Page check")}</div>
 <h2>${esc(f.title)}</h2>
 ${f.value || saving ? `<strong class="estimate">${esc(f.value || "Potential savings of " + saving)}</strong>` : ""}
 <p>${f.description ? docs(f.description).replace(/`([^`]+)`/g, "<code>$1</code>") : esc(f.detail)}</p>
 ${samples ? `<h3>Affected items</h3>${samples}` : ""}
 ${action ? `<h3>How to fix</h3><p>${esc(action)}</p>` : ""}
 ${code ? `<div class="snippet"><button id="copy">Copy</button><pre>${esc(code)}</pre></div>` : ""}
 ${verify ? `<h3>Verify</h3><p>${esc(verify)}</p>` : ""}
 <div class="source">${f.source === "site" ? "Page inspection" : "Lighthouse " + esc(f.id || "") + " · " + esc(f.score ?? "—") + "/100"}</div>`;
}
function network(n, external) {
  if (!n) return "<p>No network data for this run.</p>";
  const list = (items) =>
    items
      .map(
        (i) =>
          `<div class="resource"><span>${esc(i.type || "Request")}</span><code>${esc(i.url)}</code><span>${esc(i.status || "—")}</span><strong>${bytes(i.bytes || 0)}</strong></div>`,
      )
      .join("");
  return `<div class="sheet"><h2>${n.count} requests · ${bytes(n.bytes)} transferred</h2>
 ${!external ? "<p>External resources were blocked. This can change transfer sizes and cause missing resources.</p>" : ""}
 ${n.failedCount ? `<h3>${n.failedCount} failed requests · first 10 shown</h3>${list(n.failed)}` : ""}
 <h3>Largest transfers · top ${n.largest.length}</h3><div class="resource legend"><span>Type</span><span>Resource</span><span>HTTP</span><span>Size</span></div>${list(n.largest)}</div>`;
}
const explanations = [
  "First text or image painted",
  "Largest visible content rendered",
  "Time lost to long main-thread tasks",
  "Unexpected movement during loading",
  "How quickly visible content fills in",
];
function issueList(a, r) {
  const checks = r.checks.map((c) => ({
    ...c,
    source: "site",
    group: kind(c),
  }));
  const issues = [
    ...checks.filter((c) => c.state === "fail"),
    ...a.fixes
      .map((f) => ({
        ...f,
        group: labels[f.category] || "Lighthouse",
        state: f.score === 0 ? "fail" : "warn",
      }))
      .sort(
        (x, y) =>
          (y.savingsMs || 0) - (x.savingsMs || 0) ||
          (x.score ?? 100) - (y.score ?? 100),
      ),
    ...checks.filter(
      (c) =>
        c.state === "warn" &&
        !a.fixes.some(
          (f) => guidance[f.id] && guidance[f.id] === guidance[c.title],
        ),
    ),
  ];
  return issues;
}
export function diagnostics(a, r, metrics) {
  const issues = issueList(a, r),
    checks = r.checks;
  const tabs = ["Issues", "Metrics", "Network", "Checks", "Run"];
  if (r.siteReport) tabs.push("Pages");
  return `<div class="tabs">${tabs.map((name, i) => `<button data-tab="${i}" aria-pressed="${!i}">${name}${i === 0 ? " <b>" + issues.length + "</b>" : ""}</button>`).join("")}</div>
 ${r.siteReport ? sitePages(r) : ""}
 <section class="pane" data-pane="0">
 ${
   issues.length
     ? `<div class="workspace"><aside><input type="search" placeholder="Filter issues…" id="filter" aria-label="Filter issues">
 <div id="issues">${issues.map((f, i) => `<button class="finding" data-find="${i}" aria-pressed="${i === 0}"><small class="${f.state}">${status[f.state]} <span>· ${esc(f.group)}</span></small>${esc(f.title)}</button>`).join("")}</div></aside>
 <article id="detail" tabindex="-1">${detail(issues[0], r)}</article></div>`
     : "<div class='sheet'>No issues were reported for this device.</div>"
 }</section>
 <section data-pane="1" hidden class="sheet"><h2>Lab metrics</h2>${metrics.map((m, i) => `<div class="metric spread"><div><b>${m}</b><small>${explanations[i]}</small></div><strong>${esc(a.values[i])}<small>${a.metricScores?.[i] != null ? Math.round(a.metricScores[i] * 100) + "/100" : ""}</small></strong></div>`).join("")}</section>
 <section data-pane="2" hidden>${network(a.network, r.external)}</section>
 <section data-pane="3" hidden class="sheet"><h2>Page checks</h2><p>These checks run once for both devices.</p>${checks.map((c) => `<div class="check"><small class="${c.state}">${status[c.state]}</small><strong>${esc(c.title)}</strong><div>${esc(c.detail)}</div></div>`).join("")}</section>
 <section data-pane="4" class="sheet" hidden><h2>Run details</h2><p>${esc(r.local)} → ${esc(a.final || r.url)}</p><p>Lighthouse ${esc(a.version)} · ${r.runs > 1 ? "Median run · performance scores " + a.samples.join(" / ") : "Single run"} · External requests ${r.external ? "enabled" : "blocked"} · ${r.forward ? "Production" : "Local"} Host header</p>
 <p>Passing requires performance of at least ${r.threshold} on every tested device and no failed page checks. Lighthouse findings are listed separately.</p>
 ${Object.entries(r.results)
   .map(
     ([d, v]) =>
       `<p>${esc(d)} performance · ${v.scores[0] ?? "Unavailable"} / 100</p>`,
   )
   .join("")}
 <p>Full HTML downloads include page content and screenshots. Save them before refreshing or running another audit.</p></section>`;
}
export function wireReport(box, a, r) {
  const issues = issueList(a, r);
  if (r.siteReport) wirePages(box, r);
  const buttons = [...box.querySelectorAll("[data-find]")];
  const panel = box.querySelector("#detail");
  function select(btn) {
    for (const b of buttons) b.setAttribute("aria-pressed", String(b === btn));
    panel.innerHTML = btn
      ? detail(issues[Number(btn.dataset.find)], r)
      : "<p>No matching issues.</p>";
    panel.scrollTop = 0;
  }
  for (const b of buttons)
    b.onclick = () => {
      select(b);
      if (matchMedia("(max-width:760px)").matches)
        panel.scrollIntoView({ block: "nearest" });
    };
  if (panel) {
    box.querySelector("#filter").oninput = (e) => {
      const q = e.target.value.toLowerCase().trim();
      buttons.forEach(
        (b, i) =>
          (b.hidden = !(b.textContent + " " + (issues[i].id || ""))
            .toLowerCase()
            .includes(q)),
      );
      select(buttons.find((b) => !b.hidden));
    };
    panel.onclick = async (e) => {
      if (e.target.id === "copy") {
        const b = e.target;
        try {
          await navigator.clipboard.writeText(b.nextElementSibling.textContent);
          b.textContent = "Copied";
        } catch {
          b.textContent = "Select text";
        }
      }
    };
  }
  for (const b of box.querySelectorAll("[data-tab]"))
    b.onclick = () => {
      box
        .querySelectorAll("[data-tab]")
        .forEach((t) => t.setAttribute("aria-pressed", String(t === b)));
      box
        .querySelectorAll("[data-pane]")
        .forEach((p) => (p.hidden = p.dataset.pane !== b.dataset.tab));
    };
}

function sitePages(r) {
  const { pages, notes, skipped } = r.siteReport;
  const broken = pages.filter((p) => p.error || p.status >= 400).length;
  return `<section data-pane="5" hidden class="sheet siteSheet">
 <div class="spread"><h2>${pages.length} pages and states visited</h2><button id="csv">Download CSV ↓</button></div>
 <p>${broken} broken or unreachable · ${pages.filter((p) => p.issues.length).length} with findings · ${pages.filter((p) => p.scores).length} measured with Lighthouse</p>
 ${notes.map((n) => `<p class="warn">${esc(n)}</p>`).join("")}
 ${Object.entries(skipped)
   .map(([key, n]) => `<p>Skipped · ${esc(key)} (${n})</p>`)
   .join("")}
 <div class="pageFilter"><input id="pageSearch" type="search" placeholder="Search paths, titles or issues" aria-label="Search pages"><select id="pageFilter" aria-label="Filter pages"><option value="all">All URLs</option><option value="issues">With findings</option><option value="broken">Broken or unreachable</option></select></div>
 <p>Expand a row for metadata and the referring page. Scores above are for the starting page.</p>
 <div id="pageList">${pages
   .map(
     (p, i) => `<details class="pageItem">
 <summary><span class="${p.status >= 400 || p.error ? "fail" : p.status ? "pass" : "warn"}">${p.status || "Error"}</span><strong>${esc(p.url.slice(r.origin.length))}${p.steps?.length ? " → " + esc(p.steps.join(" → ")) : ""}</strong><span>${p.issues.length ? p.issues.length + (p.issues.length === 1 ? " finding" : " findings") : "Clear"}</span></summary>
 ${p.steps?.length ? "<p>Interaction snapshot · The HTTP status belongs to the starting URL. Lighthouse scores apply only to directly loaded pages.</p>" : ""}
 <p>Found via <b>${esc(p.from)}</b></p>
 ${p.issues.map((x) => `<p class="warn">${esc(x)}</p>`).join("")}
 <p>${esc(p.error || p.measureError)}</p>
 ${
   p.final
     ? `<dl>${[
         ["Final URL", p.final],
         ["Links", p.linkCount ?? "—"],
         ["Title", p.title],
         ["Description", p.description],
         ["Canonical", p.canonical],
         ["H1 count", p.h1],
         ["In sitemap", p.inSitemap ? "Yes" : "No"],
       ]
         .map(([key, v]) => `<dt>${key}</dt><dd>${esc(v ?? "") || "—"}</dd>`)
         .join("")}</dl>`
     : ""
 }
 ${Object.entries(p.scores || {})
   .map(
     ([device, s]) =>
       `<p><strong>${esc(device)}</strong> · ${labels.map((l, j) => l + " " + (s[j] ?? "—")).join(" · ")}</p>`,
   )
   .join("")}
 <button data-audit="${i}">Open in single-page setup →</button></details>`,
   )
   .join("")}</div><p id="noPages" hidden>No matching URLs.</p></section>`;
}
function wirePages(box, r) {
  const pages = r.siteReport.pages;
  const search = box.querySelector("#pageSearch"),
    filter = box.querySelector("#pageFilter");
  search.oninput = filter.onchange = () => {
    let count = 0;
    box.querySelectorAll(".pageItem").forEach((el, i) => {
      const p = pages[i];
      el.hidden = !!(
        (filter.value === "broken" && !p.error && !(p.status >= 400)) ||
        (filter.value === "issues" && !p.issues.length) ||
        ![p.url, p.title, ...(p.steps || []), ...p.issues]
          .join(" ")
          .toLowerCase()
          .includes(search.value.trim().toLowerCase())
      );
      if (!el.hidden) count++;
    });
    box.querySelector("#noPages").hidden = count > 0;
  };
  box.querySelector("#csv").onclick = () => {
    const rows = [
      [
        "URL",
        "HTTP",
        "Source",
        "Clicks",
        "Title",
        "Description",
        "Canonical",
        "Issues",
        "Mobile performance",
        "Desktop performance",
      ],
      ...pages.map((p) => [
        p.url,
        p.status,
        p.from,
        p.steps?.join(" → "),
        p.title,
        p.description,
        p.canonical,
        p.issues.join(" | "),
        p.scores?.mobile?.[0],
        p.scores?.desktop?.[0],
      ]),
    ];
    const text = rows
      .map((row) =>
        row
          .map(
            (v) =>
              '"' +
              String(v ?? "")
                .replace(/^([\s]*[=+@-])/, "'$1")
                .replaceAll('"', '""') +
              '"',
          )
          .join(","),
      )
      .join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([text], { type: "text/csv;charset=utf-8" }),
    );
    a.download = "launchcheck-pages.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
}
