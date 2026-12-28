import { crawl } from "./crawl.js";
import { ReportGenerator } from "lighthouse/report/generator/report-generator.js";
import { extras } from "./extras.js";
import http from "node:http";
import https from "node:https";
import { createHash, createPublicKey } from "node:crypto";
import { isIP } from "node:net";
import forge from "node-forge";
import puppeteer from "puppeteer-core";
import { Launcher } from "chrome-launcher";
import lighthouse from "lighthouse";
import desktop from "lighthouse/core/config/desktop-config.js";
import robots from "robots-parser";
import { inspectMarkup, parseSitemap } from "./markup.js";

export function settings({
  local,
  domain = "",
  site = false,
  signedIn = false,
  waitMs = 0,
  paths = "",
  deep = false,
  limit = 100,
  device = "both",
  runs = 1,
  external = false,
  forward = false,
}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000)
    throw Error("Page limit must be 1–1000.");
  if (!Number.isInteger(waitMs) || waitMs < 0 || waitMs > 10000)
    throw Error("Wait must be 0 to 10000 ms.");
  const journeys = site
    ? paths
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const [path, ...steps] = line.split(/\s+\|\s+/);
          if (
            !/^\/(?![\/\\])/.test(path) ||
            steps.length > 6 ||
            new URL(path, "https://preview.example").origin !==
              "https://preview.example"
          )
            throw Error(
              "Enter a local path followed by up to six selectors separated by spaces around |.",
            );
          return { path, steps };
        })
    : [];
  if (journeys.length > 30) throw Error("Use at most 30 interaction paths.");
  const src = new URL(local.includes("://") ? local : "http://" + local);
  domain = domain.trim() || "preview.example";
  const dest = new URL(domain.includes("://") ? domain : "https://" + domain);
  if (
    !["http:", "https:"].includes(src.protocol) ||
    (!/^(?:[a-z0-9-]+\.)+test$/.test(src.hostname) &&
      !["localhost", "127.0.0.1", "[::1]"].includes(src.hostname)) ||
    src.username ||
    src.password
  )
    throw Error("Use a localhost, .test or loopback URL without credentials.");
  if (
    dest.protocol !== "https:" ||
    dest.port ||
    dest.href !== dest.origin + "/" ||
    isIP(dest.hostname) ||
    !/^([a-z0-9-]+\.)+[a-z0-9-]+$/.test(dest.hostname) ||
    dest.hostname.endsWith(".localhost")
  )
    throw Error("Enter a future HTTPS domain without a path or port.");
  if (
    !["mobile", "desktop", "both"].includes(device) ||
    ![1, 3, 5].includes(runs)
  )
    throw Error("Invalid test options.");
  return {
    local: src.href,
    site: !!site,
    signedIn: !!signedIn,
    waitMs,
    journeys,
    deep: !!site && !!deep,
    limit,
    origin: dest.origin,
    url: dest.origin + src.pathname + src.search + src.hash,
    device,
    runs,
    external: !!external,
    forward: !!forward,
  };
}

function certificate(host) {
  const p = forge.pki,
    keys = p.rsa.generateKeyPair(2048),
    c = p.createCertificate();
  c.publicKey = keys.publicKey;
  c.serialNumber = "01";
  c.validity.notBefore = new Date(Date.now() - 60000);
  c.validity.notAfter = new Date(Date.now() + 86400000);
  const attrs = [{ name: "commonName", value: host }];
  c.setSubject(attrs);
  c.setIssuer(attrs);
  c.setExtensions([
    { name: "subjectAltName", altNames: [{ type: 2, value: host }] },
  ]);
  c.sign(keys.privateKey, forge.md.sha256.create());
  const cert = p.certificateToPem(c);
  const pin = createHash("sha256")
    .update(createPublicKey(cert).export({ type: "spki", format: "der" }))
    .digest("base64");
  return { cert, key: p.privateKeyToPem(keys.privateKey), pin };
}

export async function bridge(opts) {
  const src = new URL(opts.local),
    host = new URL(opts.origin).hostname;
  const { pin, ...tls } = certificate(host);
  const server = https.createServer(tls, (req, res) => {
    if (req.headers.host !== host || !req.url.startsWith("/"))
      return res.writeHead(400).end();
    const headers = {
      ...req.headers,
      host: opts.forward ? host : src.host,
      "x-forwarded-host": host,
      "x-forwarded-proto": "https",
    };
    delete headers.connection;
    const upstream = (src.protocol === "https:" ? https : http).request(
      src.origin,
      {
        ...(src.hostname.endsWith(".test")
          ? { hostname: "127.0.0.1", servername: src.hostname }
          : {}),
        method: req.method,
        path: req.url,
        headers,
        rejectUnauthorized: false,
        timeout: 30000,
      },
      (r) => {
        if (r.headers.location) {
          try {
            const loc = new URL(r.headers.location, src);
            if (loc.origin === src.origin)
              r.headers.location =
                opts.origin + loc.pathname + loc.search + loc.hash;
          } catch {}
        }
        res.writeHead(r.statusCode, r.headers);
        r.on("error", () => res.destroy()).pipe(res);
      },
    );
    upstream.on("timeout", () => upstream.destroy(Error("Timeout")));
    upstream.on("error", (e) => {
      if (!res.headersSent) res.writeHead(502);
      res.end(e.message);
    });
    res.on("close", () => upstream.destroy());
    req.pipe(upstream);
  });
  await new Promise((ok, fail) =>
    server.once("error", fail).listen(0, "127.0.0.1", ok),
  );
  const port = server.address().port;
  return {
    args: [
      ...(opts.external
        ? ["--no-proxy-server"]
        : [
            "--proxy-server=http://127.0.0.1:1",
            "--proxy-bypass-list=<-loopback>;https://" + host,
          ]),
      "--disable-quic",
      "--ignore-certificate-errors-spki-list=" + pin,
      "--host-resolver-rules=MAP " +
        host +
        ":443 127.0.0.1:" +
        port +
        (opts.external ? "" : ", MAP * ~NOTFOUND"),
    ],
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}

export async function inspect(page, opts) {
  const checks = [];
  const add = (title, state, detail) =>
    checks.push({ title, state, detail: detail.slice(0, 1000) });
  const response = await page.goto(opts.url, {
    waitUntil: "domcontentloaded",
    timeout: 30000,
  });
  await page
    .waitForNetworkIdle({ idleTime: 350, timeout: 3000 })
    .catch(() => {});
  if (opts.waitMs)
    await new Promise((resolve) => setTimeout(resolve, opts.waitMs));
  const current = new URL(page.url());
  if (current.origin !== opts.origin)
    throw Error(
      "Page redirected outside the simulated domain. Check your site URL and redirects.",
    );
  current.hash = "";
  const status = response.status();
  if (status === 502)
    throw Error(
      "Local server unavailable. Check the URL and start your production build.",
    );
  add(
    "Page response",
    status === 200 ? "pass" : "fail",
    status + " · " + current.href,
  );
  const read = async (path) =>
    page.evaluate(async (path) => {
      try {
        const r = await fetch(path, {
          redirect: "manual",
          signal: AbortSignal.timeout(10000),
        });
        return { code: r.status, text: (await r.text()).slice(0, 5000000) };
      } catch {
        return { code: 0, text: "" };
      }
    }, path);
  const file = await read("/robots.txt");
  const valid = file.code === 200 && !/^\s*</.test(file.text);
  const parser = robots(opts.origin + "/robots.txt", valid ? file.text : "");
  add(
    "robots.txt",
    valid ? "pass" : "warn",
    valid
      ? "Found at /robots.txt"
      : file.code === 404
        ? "Missing (404). No robots restrictions declared."
        : "Unexpected response or redirect (" +
          file.code +
          "). Serve plain text at /robots.txt.",
  );
  const blocked = parser.isDisallowed(current.href, "Googlebot");
  const line = parser.getMatchingLineNumber(current.href, "Googlebot");
  const rule =
    line > 0
      ? " · robots.txt line " +
        line +
        " · " +
        file.text.split(/\r?\n/)[line - 1]?.trim()
      : "";
  add(
    "Googlebot access",
    blocked ? "fail" : valid || file.code === 404 ? "pass" : "warn",
    blocked
      ? "Disallowed by robots.txt for " + current.pathname + rule
      : valid || file.code === 404
        ? "No blocking rule for " + current.pathname + rule
        : "Could not verify access.",
  );
  const realm = page.mainFrame().isolatedRealm();
  const markup = await realm.evaluate(inspectMarkup, await response.text());
  const { title, description, headings } = markup;
  add(
    "Page title",
    title ? "pass" : "warn",
    title || "The rendered page has no title.",
  );
  add(
    "Meta description",
    description ? "pass" : "warn",
    description || "No non-empty description in the rendered head.",
  );
  add(
    "Main heading",
    headings.length === 1 ? "pass" : "warn",
    headings.length +
      " non-empty H1 elements" +
      (headings.length ? " · " + headings.join(" / ") : ""),
  );
  const directives = [
    response.headers()["x-robots-tag"],
    ...markup.directives,
  ].filter(Boolean);
  add(
    "Indexing directives",
    directives.some((s) => /\b(noindex|none)\b/i.test(s)) ? "fail" : "pass",
    [...new Set(directives)].join(" · ") || "No noindex directive found.",
  );
  const links = await page.evaluate(() =>
    Array.from(
      document.querySelectorAll('link[rel~="canonical" i]'),
      (el) => el.href,
    ),
  );
  add(
    "Canonical URL",
    links.length === 1 && links[0] === current.href ? "pass" : "warn",
    links.join(", ") || "Missing. Consider adding " + current.href,
  );
  const leaks = markup.refs.filter(
    (x) =>
      !x?.startsWith(opts.origin + "/") &&
      /^(https?:)?\/\/([a-z0-9.-]+\.test|localhost|127\.0\.0\.1|\[::1\])[:/]/i.test(
        x,
      ),
  );
  add(
    "Local URL references",
    leaks.length ? "fail" : "pass",
    leaks.length
      ? leaks.length + " found · " + [...new Set(leaks)].slice(0, 8).join(" · ")
      : "No loopback links found in rendered markup.",
  );
  const map = parser.getSitemaps()[0] || opts.origin + "/sitemap.xml";
  let url;
  try {
    url = new URL(map);
  } catch {}
  if (url?.origin !== opts.origin)
    add("Sitemap", "warn", "Check the declared sitemap URL · " + map);
  else {
    const xml = await read(url.pathname + url.search);
    const {
      locs,
      index,
      valid: xmlValid,
    } = await realm.evaluate(parseSitemap, xml.text);
    const wrong = locs.filter((x) => !x.startsWith(opts.origin + "/"));
    const ok = xml.code === 200 && xmlValid && locs.length;
    add(
      "Sitemap",
      ok && !wrong.length ? "pass" : "warn",
      !ok
        ? "Missing or unreadable XML at " + url.href
        : wrong.length
          ? "Check " + wrong.length + " URLs, including " + wrong[0]
          : locs.length +
            (index ? " child sitemaps" : " URLs") +
            " on " +
            opts.origin,
    );
    if (ok && !index)
      add(
        "Page in sitemap",
        locs.includes(current.href) ? "pass" : "warn",
        locs.includes(current.href)
          ? current.href
          : "Page not listed in " + map,
      );
  }
  await extras({
    markup,
    read,
    parser,
    valid,
    current,
    headers: response.headers(),
    local: opts.local,
    add,
  });
  return checks;
}

export const categories = [
  "performance",
  "accessibility",
  "best-practices",
  "seo",
];
export const metrics = [
  "first-contentful-paint",
  "largest-contentful-paint",
  "total-blocking-time",
  "cumulative-layout-shift",
  "speed-index",
];
function rows(audit) {
  return Object.values(audit?.details?.items ?? {}).filter(
    (item) => item && typeof item === "object",
  );
}
function evidence(audit) {
  return rows(audit)
    .slice(0, 6)
    .map((item) => {
      const node = item.node ?? item;
      return {
        target: String(
          node.selector || item.url || item.source?.url || item.label || "",
        ).slice(0, 350),
        snippet: node.snippet?.slice?.(0, 240),
        reason: String(
          node.explanation || item.failureReason || item.description || "",
        ).slice(0, 400),
        bytes: item.wastedBytes,
        ms: item.wastedMs,
      };
    })
    .filter((e) => e.target || e.snippet || e.reason || e.bytes || e.ms);
}
function networkSummary(audits) {
  const requests = rows(audits["network-requests"]);
  if (!requests.length) return null;
  const failed = requests.filter(
    (item) => item.statusCode >= 400 || item.failed,
  );
  const encode = (item) => ({
    url: String(item.url || "").slice(0, 400),
    status: item.statusCode,
    type: item.resourceType,
    bytes: item.transferSize,
  });
  return {
    count: requests.length,
    bytes: requests.reduce((sum, r) => sum + (r.transferSize || 0), 0),
    failedCount: failed.length,
    failed: failed.slice(0, 10).map(encode),
    largest: requests
      .sort((a, b) => b.transferSize - a.transferSize)
      .slice(0, 40)
      .map(encode),
  };
}
export function summarize(lhr) {
  if (lhr.runtimeError) throw Error(lhr.runtimeError.message);
  const scores = categories
    .map((id) => lhr.categories[id].score)
    .map((n) => (n == null ? null : Math.round(n * 100)));
  const values = metrics.map((id) => lhr.audits[id]?.displayValue || "—");
  const fixes = Object.values(lhr.audits)
    .filter(
      (a) =>
        a.score != null &&
        a.score < 0.9 &&
        a.scoreDisplayMode !== "informative",
    )
    .map((a) => ({
      title: a.title,
      id: a.id,
      score: Math.round(a.score * 100),
      category: categories.findIndex(
        (k) =>
          a.id && lhr.categories[k]?.auditRefs?.some((ref) => ref.id === a.id),
      ),
      description: a.description,
      evidence: evidence(a),
      savingsMs: a.details?.overallSavingsMs,
      savingsBytes: a.details?.overallSavingsBytes,
      detail: [
        a.description,
        ...Object.values(a.details?.items ?? {})
          .slice(0, 5)
          .map((i) => i?.node?.selector || i?.url || i?.source?.url)
          .filter(Boolean),
      ]
        .join(" · ")
        .slice(0, 1800),
      value: a.displayValue,
    }));
  return {
    scores,
    values,
    metricScores: metrics.map((id) => lhr.audits[id]?.score ?? null),
    network: networkSummary(lhr.audits),
    fixes,
    version: lhr.lighthouseVersion,
    warnings: lhr.runWarnings,
    final: lhr.finalDisplayedUrl,
  };
}
export async function audit(
  opts,
  progress = () => {},
  signal,
  includeHtml = false,
  login,
) {
  progress("Connecting to your local build");
  const proxy = await bridge(opts);
  let browser;
  const stop = () => browser?.close().catch(() => {});
  try {
    browser = await puppeteer.launch({
      executablePath: process.env.CHROME_PATH || Launcher.getInstallations()[0],
      pipe: true,
      headless: !(opts.signedIn && login?.visible),
      args: proxy.args,
    });
    signal?.addEventListener("abort", stop);
    signal?.throwIfAborted();
    progress("Checking crawl and indexing rules");
    const page = await browser.newPage();
    if (opts.signedIn) {
      if (!login) throw Error("Use the dashboard to sign in.");
      await page.goto(opts.url, {
        waitUntil: "domcontentloaded",
        timeout: 30000,
      });
      await page.bringToFront();
      await login(page);
      signal?.throwIfAborted();
      if (!page.url().startsWith(opts.origin + "/"))
        throw Error("Finish sign-in on the simulated site before continuing.");
      progress("Checking the signed-in page");
    }
    const checks = await inspect(page, opts);
    async function measure(url, html = false) {
      const results = {};
      for (const device of opts.device === "both"
        ? ["mobile", "desktop"]
        : [opts.device]) {
        const samples = [];
        for (let i = 1; i <= opts.runs; i++) {
          signal?.throwIfAborted();
          progress(
            url.slice(opts.origin.length, 130) +
              " · Running " +
              device +
              " Lighthouse · " +
              i +
              " of " +
              opts.runs,
          );
          const context = opts.signedIn
            ? browser.defaultBrowserContext()
            : await browser.createBrowserContext();
          const tab = await context.newPage();
          try {
            const { lhr } = await lighthouse(
              url,
              {
                onlyCategories: categories,
                logLevel: "error",
                disableStorageReset: !!opts.signedIn,
              },
              device === "desktop" ? desktop : undefined,
              tab,
            );
            if (lhr.runtimeError) throw Error(lhr.runtimeError.message);
            if (new URL(lhr.finalDisplayedUrl).origin !== opts.origin)
              throw Error("Unexpected redirect outside preview");
            samples.push({
              summary: summarize(lhr),
              lhr: html ? lhr : null,
            });
          } finally {
            await (opts.signedIn ? tab.close() : context.close()).catch(
              () => {},
            );
          }
        }
        samples.sort((a, b) => a.summary.scores[0] - b.summary.scores[0]);
        const median = samples[Math.floor(samples.length / 2)];
        results[device] = {
          ...median.summary,
          html: html
            ? ReportGenerator.generateReportHtml(median.lhr)
            : undefined,
          samples: samples.map((s) => s.summary.scores[0]),
        };
      }
      return results;
    }
    const siteReport = opts.site
      ? await crawl(browser, page, opts, progress, signal, measure)
      : undefined;
    await page.close();
    const results = await measure(opts.url, includeHtml);
    if (siteReport) {
      siteReport.pages[0].scores = Object.fromEntries(
        Object.entries(results).map(([d, r]) => [d, r.scores]),
      );
      const broken = siteReport.pages.filter(
        (p) => p.error || p.status >= 400 || p.measureError,
      );
      if (broken.length)
        checks.push({
          title: "Site crawl errors",
          state: "fail",
          detail:
            broken.length +
            " pages failed. Open Pages to review the URLs and referring pages.",
        });
    }
    return {
      ...opts,
      siteReport,
      checks,
      results,
      date: new Date().toISOString(),
    };
  } finally {
    signal?.removeEventListener("abort", stop);
    await stop();
    proxy.close();
  }
}
