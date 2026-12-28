import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { settings, audit, summarize, categories } from "./audit.js";
import { demo } from "./demo.js";

test("input scope and route mapping", () => {
  for (const local of [
    "https://public.com",
    "https://localhost.evil.org",
    "file:///x",
    "https://a:b@localhost",
    "127.0.0.2",
  ])
    assert.throws(() => settings({ local }));
  assert.equal(
    settings({ local: "store.test/about?a=3" }).url,
    "https://preview.example/about?a=3",
  );
  assert.throws(() =>
    settings({ local: "localhost", domain: "example.com/path" }),
  );
});
test("Laragon host, disallowed route, directory listing and indexing rules", async (t) => {
  const server = http.createServer((req, res) => {
    if (req.headers.host !== "fixture.test:" + server.address().port)
      return res.writeHead(400).end();
    if (req.url === "/robots.txt")
      return res.end(
        "User-agent: Googlebot\nDisallow: /folder\nUser-agent: GPTBot\nDisallow: /",
      );
    if (req.url === "/llms.txt")
      return res.end("# Demo\n\n## Docs\n- [Guide](/guide)");
    res.setHeader("X-Robots-Tag", "noindex");
    res.setHeader("Content-Type", "text/html");
    res.end(
      '<!doctype html><title>Index of /folder/</title><h1>Index of /folder/</h1><a href="http://fixture.test/a">link</a>',
    );
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  t.after(() => server.close());
  const report = await audit(
    settings({
      local: "fixture.test:" + server.address().port + "/folder/",
      device: "mobile",
    }),
  );
  const check = (title) => report.checks.find((c) => c.title === title);
  for (const title of [
    "Googlebot access",
    "Indexing directives",
    "Directory listing",
    "Local URL references",
  ])
    assert.equal(check(title).state, "fail", title);
  assert.match(check("GPTBot").detail, /Disallowed/);
  assert.equal(check("llms.txt").state, "pass");
  assert.equal(check("Page response").state, "pass");
});
test("both Lighthouse profiles on a local build", async (t) => {
  const server = demo();
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  t.after(() => server.close());
  const report = await audit(
    settings({
      local: "127.0.0.1:" + server.address().port,
      domain: "sample.test",
    }),
  );
  assert.deepEqual(
    report.checks.filter((c) => c.state === "fail"),
    [],
  );
  for (const device of ["mobile", "desktop"]) {
    assert.equal(report.results[device].final, "https://sample.test/");
    assert.ok(report.results[device].scores.every(Number.isFinite));
    assert.ok(report.results[device].network.count > 0);
    assert.equal(report.results[device].metricScores.length, 5);
  }
});

test("Lighthouse findings accept keyed, absent and array items", () => {
  const finding = { score: 0, title: "Issue", description: "Review" };
  const { fixes } = summarize({
    categories: Object.fromEntries(categories.map((id) => [id, { score: 1 }])),
    audits: {
      keyed: { ...finding, details: { items: { one: { url: "/one" } } } },
      missing: finding,
      rows: {
        ...finding,
        details: { items: [null, { node: { selector: "main" } }] },
      },
    },
  });
  assert.deepEqual(
    fixes.map((f) => f.detail),
    ["Review · /one", "Review", "Review · main"],
  );
});

test("site crawl follows sitemap indexes, deduplicates, limits and measures", async (t) => {
  const server = http.createServer((req, res) => {
    if (req.url === "/robots.txt")
      return res.end("User-agent: *\nDisallow: /only-map");
    if (req.url === "/sitemap.xml")
      return res.end(
        "<sitemapindex><sitemap><loc>https://demo.test/child.xml</loc></sitemap></sitemapindex>",
      );
    if (req.url === "/child.xml")
      return res.end(
        "<urlset><url><loc>https://demo.test/only-map</loc></url></urlset>",
      );
    res
      .setHeader("Content-Type", "text/html")
      .end(
        '<!doctype html><title>Same</title><h1>Sample</h1><a href="/linked#foo">one</a><a href="/linked?utm_source=test">two</a><a href="/logout">skip</a><a href="https://external.test/">outside</a>',
      );
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  t.after(() => server.close());
  const opts = settings({
    local: "127.0.0.1:" + server.address().port,
    domain: "demo.test",
    device: "desktop",
    site: true,
    limit: 2,
    deep: true,
  });
  const { siteReport: r } = await audit(opts);
  assert.equal(r.pages.length, 2);
  assert.equal(r.sitemaps, 2);
  assert.equal(r.remaining, 1);
  assert.equal(r.pages[1].from, "Sitemap");
  assert.ok(r.pages[1].issues.includes("Googlebot blocked"));
  assert.ok(r.pages[0].issues.includes("Duplicate title"));
  assert.ok(r.pages.every((p) => p.scores.desktop.length === 4));
});

test("Chrome follows JavaScript-created routes and skips JSON page scoring", async (t) => {
  const server = http.createServer((req, res) => {
    if (req.url === "/robots.txt" || req.url === "/sitemap.xml")
      return res.writeHead(404).end();
    if (req.url === "/api/data")
      return res.setHeader("Content-Type", "application/json").end("{}");
    res
      .setHeader("Content-Type", "text/html")
      .end(
        req.url === "/products"
          ? '<title>Products</title><h1>Products</h1><a href="/api/data">Data</a>'
          : '<!doctype html><title>App</title><main></main><script>setTimeout(()=>{const a=document.createElement("a");a.href="/products";a.textContent="Products";document.querySelector("main").append(a)},50)</script>',
      );
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  t.after(() => server.close());
  const {
    siteReport: { pages },
  } = await audit(
    settings({
      local: "127.0.0.1:" + server.address().port,
      device: "mobile",
      site: true,
      deep: true,
    }),
  );
  assert.equal(pages[1].title, "Products");
  assert.equal(pages[1].scores.mobile.length, 4);
  assert.equal(pages[2].status, 200);
  assert.ok(pages[2].issues.includes("Non-HTML response"));
  assert.equal(pages[2].scores, undefined);
});

test("signed-in crawl renders delayed menus, route fragments and protected pages", async (t) => {
  let forbidden = false;
  const server = http.createServer((req, res) => {
    if (req.url === "/robots.txt" || req.url === "/sitemap.xml")
      return res.writeHead(404).end();
    if (req.url === "/forbidden") forbidden = true;
    res.setHeader("Content-Type", "text/html");
    if (!req.headers.cookie?.includes("fixture=active"))
      return res.end(
        "<title>Login</title><button onclick=\"document.cookie='fixture=active; path=/'\">Sign in</button>",
      );
    if (req.url === "/private")
      return res.end("<title>Members</title><h1>Welcome</h1>");
    res.end(`<!doctype html><title>Dashboard</title><h1>Dashboard</h1>
   <a href="#heading">Jump</a><a href="#/reports">Reports</a>
   <button id="menu" onclick="document.querySelector('#more').hidden=false">Menu</button>
   <button hidden id="more" onclick="setTimeout(()=>{document.title='Open menu';document.body.insertAdjacentHTML('beforeend','<a href=/private>Private</a>')},350)">More</button>
   <button id="bad" onclick="location.href='/forbidden'">Delete</button>
   <script>if(location.hash==='#/reports')document.title='Reports'</script>`);
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  t.after(() => server.close());
  const opts = settings({
    local: "127.0.0.1:" + server.address().port,
    site: true,
    signedIn: true,
    waitMs: 200,
    device: "desktop",
    paths: "/ | #menu | #more\n/ | #bad",
  });
  const r = await audit(
    opts,
    () => {},
    undefined,
    false,
    async (page) => {
      await page.click("button");
    },
  );
  const pages = r.siteReport.pages;
  assert.ok(pages.some((p) => p.title === "Members"));
  assert.ok(pages.some((p) => p.title === "Open menu"));
  assert.ok(pages.some((p) => p.title === "Reports"));
  assert.ok(!pages.some((p) => p.url.endsWith("#heading")));
  assert.ok(pages.some((p) => p.error?.includes("non-form")));
  assert.equal(forbidden, false);
  assert.ok(!JSON.stringify(r).includes("fixture=active"));
});
