import robots from "robots-parser";
import { parseSitemap } from "./markup.js";

export async function crawl(browser, start, opts, progress, signal, measure) {
  const { origin, limit } = opts,
    local = new URL(opts.local).origin;
  const pages = [],
    notes = [],
    queue = new Map(),
    skipped = {},
    maps = new Set(),
    listed = new Set();
  const skip = (reason) => {
    skipped[reason] = (skipped[reason] || 0) + 1;
  };
  function normalize(raw) {
    try {
      const u = new URL(raw, origin);
      if (u.username || u.password || ![origin, local].includes(u.origin))
        return;
      if (!/^#!?\//.test(u.hash)) u.hash = "";
      for (const key of [...u.searchParams.keys()])
        if (/^(utm_|fbclid$|gclid$)/i.test(key)) u.searchParams.delete(key);
      return origin + u.pathname + u.search + u.hash;
    } catch {}
  }
  const entry = normalize(opts.url);
  function add(raw, from, steps = []) {
    const url = normalize(raw);
    if (!url) return;
    const key = JSON.stringify([url, steps]);
    if (queue.has(key)) {
      const item = queue.get(key);
      if (item.from === "Sitemap" && from !== "Sitemap") item.from = from;
      return;
    }
    if (
      url !== entry &&
      /\.(?:webp|avif|png|jpe?g|gif|svg|ico|pdf|zip|mp[34]|mov|css|js|woff2?|xml|txt|csv|docx?)$/i.test(
        new URL(url).pathname,
      )
    )
      return;
    if (
      url !== entry &&
      /(?:^|[/?&=])(?:log-?out|sign-?out|delete|remove|unsubscribe|add-to-cart|checkout|wp-admin)(?:[/?&=]|$)/i.test(
        url,
      )
    ) {
      skip("Action links");
      return;
    }
    if (queue.size >= limit * 10) {
      skip("Discovery buffer full");
      return;
    }
    queue.set(key, { url, from, steps, issues: [] });
  }
  add(entry, "Start");
  for (const { path, steps } of opts.journeys || [])
    add(origin + path, "Custom path", steps);
  add(origin + "/", "Site root");
  const read = (path) =>
    start.evaluate(async (path) => {
      try {
        const r = await fetch(path, {
          redirect: "manual",
          signal: AbortSignal.timeout(8000),
        });
        return {
          status: r.status,
          text: r.ok ? (await r.text()).slice(0, 10000000) : "",
        };
      } catch {
        return { status: 0, text: "" };
      }
    }, path);
  progress("Reading robots.txt and sitemap indexes");
  const file = await read("/robots.txt");
  const valid = file.status === 200 && !/^\s*</.test(file.text);
  if (!valid && file.status !== 404)
    notes.push(
      "Could not verify robots.txt. Check crawl permissions manually.",
    );
  const rules = robots(origin + "/robots.txt", valid ? file.text : "");
  const pending = rules.getSitemaps();
  if (!pending.length) pending.push(origin + "/sitemap.xml");
  while (pending.length && maps.size < 40) {
    signal?.throwIfAborted();
    const url = normalize(pending.shift());
    if (!url) {
      skip("Off-site sitemaps");
      continue;
    }
    if (maps.has(url)) continue;
    maps.add(url);
    const xml = await read(url);
    const {
      locs,
      index,
      valid: xmlValid,
    } = await start
      .mainFrame()
      .isolatedRealm()
      .evaluate(parseSitemap, xml.text);
    if (!xmlValid) {
      notes.push("Unreadable sitemap · " + url);
      continue;
    }
    if (xml.text.length === 10000000)
      notes.push("Sitemap truncated at 10 million characters · " + url);
    locs.forEach((loc) => {
      const link = normalize(loc);
      if (!link) {
        skip("Off-site sitemap entries");
        return;
      }
      if (index) {
        pending.push(link);
        return;
      }
      listed.add(link);
      add(link, "Sitemap");
    });
  }
  if (pending.length) notes.push("Sitemap limit reached (40 files).");
  const context = opts.signedIn
    ? browser.defaultBrowserContext()
    : await browser.createBrowserContext();
  const page = await context.newPage();
  const settle = async () => {
    await page
      .waitForNetworkIdle({ idleTime: 250, timeout: 2000 })
      .catch(() => {});
    if (opts.waitMs)
      await new Promise((resolve) => setTimeout(resolve, opts.waitMs));
    signal?.throwIfAborted();
  };
  try {
    page.on("dialog", (dialog) => dialog.dismiss().catch(() => {}));
    await page.setBypassServiceWorker(true);
    await page.setRequestInterception(true);
    page.on("request", (req) => {
      const u = req.url();
      const blocked =
        !["GET", "HEAD"].includes(req.method()) ||
        (!u.startsWith(origin + "/") && !/^(data|blob):/.test(u));
      (blocked ? req.abort() : req.continue()).catch(() => {});
    });
    for (const item of queue.values()) {
      signal?.throwIfAborted();
      if (pages.length >= limit) break;
      pages.push(item);
      progress(
        "Crawling " +
          pages.length +
          " / " +
          queue.size +
          " discovered · " +
          item.url.slice(origin.length, 140),
      );
      try {
        await page.goto("about:blank");
        const res = await page.goto(item.url, {
          waitUntil: "domcontentloaded",
          timeout: 15000,
        });
        item.status = res.status();
        if (item.status >= 400) {
          item.issues.push("HTTP " + item.status);
          continue;
        }
        if (!/html/i.test(res.headers()["content-type"] || "")) {
          item.issues.push("Non-HTML response");
          continue;
        }
        await settle();
        const initial = normalize(page.url());
        if (item.steps.length && initial !== item.url)
          throw Error(
            "Page redirected before interaction. Check the route and login.",
          );
        for (const selector of item.steps) {
          await page.waitForSelector(selector, {
            visible: true,
            timeout: 4000,
          });
          const allowed = await page.evaluate((sel) => {
            const elements = document.querySelectorAll(sel);
            const el = elements[0];
            return (
              elements.length === 1 &&
              !el.closest("form,[download],input,textarea,[contenteditable]") &&
              !/\b(delete|remove|logout|sign out|log out|purchase|checkout|submit|unsubscribe|pay)\b/i.test(
                [
                  el.textContent,
                  el.getAttribute("aria-label"),
                  el.getAttribute("href"),
                ].join(" "),
              )
            );
          }, selector);
          if (!allowed)
            throw Error(
              "Selector must match one non-form navigation control: " +
                selector,
            );
          await page.click(selector);
          await settle();
        }
        const final = normalize(page.url());
        if (!final) throw Error("Outside local site");
        item.final = final;
        if (item.steps.length) {
          if (final !== initial)
            add(final, "Interaction on " + item.url.slice(origin.length));
        } else if (final !== item.url)
          item.issues.push("Redirect → " + final.slice(origin.length));
        const data = await page.evaluate(() => ({
          title: document.title.trim().slice(0, 300),
          description:
            document
              .querySelector('meta[name="description" i]')
              ?.content.trim()
              .slice(0, 500) || "",
          h1: [...document.querySelectorAll("h1")].filter((el) =>
            el.textContent.trim(),
          ).length,
          canonical:
            document.querySelector('link[rel~="canonical" i]')?.href || "",
          robots: [
            ...document.querySelectorAll(
              'meta[name="robots" i],meta[name="googlebot" i]',
            ),
          ]
            .map((el) => el.content)
            .join(","),
          links: [
            ...document.querySelectorAll("a[href]:not([download]),area[href]"),
          ]
            .map((a) => a.href)
            .filter((x) => typeof x === "string" && /^https?:/.test(x)),
        }));
        const { links, ...meta } = data;
        Object.assign(item, meta);
        const documentUrl = final.split("#")[0];
        item.inSitemap = listed.has(documentUrl);
        if (!item.title) item.issues.push("Missing title");
        if (!item.description) item.issues.push("Missing meta description");
        if (item.h1 !== 1) item.issues.push(item.h1 + " H1 headings");
        if (!item.canonical) item.issues.push("Missing canonical");
        else if (item.canonical !== documentUrl)
          item.issues.push("Different canonical");
        if (
          /\b(noindex|none)\b/i.test(
            data.robots + "," + (res.headers()["x-robots-tag"] || ""),
          )
        )
          item.issues.push("Noindex");
        if (rules.isDisallowed(final, "Googlebot"))
          item.issues.push("Googlebot blocked");
        if (listed.size && !item.inSitemap) item.issues.push("Not in sitemap");
        item.linkCount = links.length;
        for (const link of links)
          add(
            link,
            final.slice(origin.length) +
              (item.steps.length ? " via " + item.steps.join(" → ") : ""),
          );
      } catch (e) {
        signal?.throwIfAborted();
        item.error = e.message;
        item.issues.push("Could not load page");
        continue;
      }
    }
  } finally {
    await (opts.signedIn ? page.close() : context.close()).catch(() => {});
  }
  for (const field of ["title", "description"]) {
    const groups = new Map();
    for (const p of pages)
      if (p[field]) {
        const key = p[field].toLowerCase().replace(/\s+/g, " ");
        if (!groups.has(key)) groups.set(key, new Set());
        groups.get(key).add(p.final);
        p.key = key;
      }
    for (const p of pages)
      if (p.key) {
        if (groups.get(p.key).size > 1) p.issues.push("Duplicate " + field);
        delete p.key;
      }
  }
  const remaining = queue.size - pages.length;
  if (remaining)
    notes.push(
      remaining +
        " discovered URLs not visited. Increase the page limit to continue.",
    );
  if (opts.deep) {
    const measured = new Set([entry, normalize(start.url())]);
    for (const p of pages) {
      if (p.steps.length || !p.final || measured.has(p.final)) continue;
      measured.add(p.final);
      signal?.throwIfAborted();
      try {
        const results = await measure(p.final);
        p.scores = Object.fromEntries(
          Object.entries(results).map(([device, result]) => [
            device,
            result.scores,
          ]),
        );
      } catch (e) {
        signal?.throwIfAborted();
        p.issues.push("Lighthouse failed");
        p.measureError = e.message;
      }
    }
  }
  return { pages, notes, skipped, remaining, sitemaps: maps.size };
}
