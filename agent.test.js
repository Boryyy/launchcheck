import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { fork, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { demo } from "./demo.js";
import { prepare } from "./agent-core.js";
test("agent inputs are local, explicit and typed", () => {
  for (const body of [
    { url: "https://public.com" },
    { url: "localhost", signedIn: true },
    { url: "localhost", deep: "false" },
    { url: "localhost", limit: 0 },
  ])
    assert.throws(() => prepare(body));
  assert.equal(prepare({ url: "localhost:3000" }).opts.site, true);
});
test(
  "API sync, async, validation, authorization and cancellation",
  { timeout: 180000 },
  async (t) => {
    const app = fork(new URL("./server.js", import.meta.url), [], {
      env: { ...process.env, PORT: "0", LAUNCHCHECK_API_TOKEN: "fixture" },
    });
    t.after(() => app.kill());
    const [{ url }] = await once(app, "message", {
      signal: AbortSignal.timeout(20000),
    });
    const target = demo().listen(0, "127.0.0.1");
    t.after(() => target.close());
    await once(target, "listening");
    const body = {
      url: "127.0.0.1:" + target.address().port,
      domain: "sample.test",
      device: "mobile",
      threshold: 0,
    };
    const headers = {
      authorization: "Bearer fixture",
      "content-type": "application/json",
    };
    // Page audits can outlast an idle socket in the test client's connection pool.
    const call = async (path, method = "GET", data, extra = {}) => {
      try {
        const response = await fetch(url + "/api/v1" + path, {
          signal: t.signal,
          method,
          headers: { ...headers, connection: "close", ...extra },
          body: JSON.stringify(data),
        });
        return { status: response.status, body: await response.json() };
      } catch (cause) {
        throw new Error(method + " " + path + " failed", { cause });
      }
    };
    assert.equal(
      (await call("/health", "GET", undefined, { authorization: "" })).status,
      401,
    );
    assert.equal(
      (
        await call("/health", "GET", undefined, {
          origin: "https://example.test",
        })
      ).status,
      403,
    );
    assert.equal((await call("/audit", "POST", {})).status, 400);
    const sync = await call("/audit", "POST", { ...body, site: false });
    assert.equal(sync.status, 200);
    const result = sync.body;
    assert.ok(result.passed);
    assert.ok(Number.isFinite(result.devices.mobile.scores.seo));
    assert.equal(result.report, undefined);
    const start = await call("/jobs", "POST", { ...body, full: true });
    assert.equal(start.status, 202);
    const { id } = start.body;
    assert.equal((await call("/jobs", "POST", body)).status, 409);
    let job;
    do {
      await sleep(350);
      job = (await call("/jobs/" + id)).body;
    } while (job.status === "running");
    assert.equal(job.status, "completed", job.error);
    assert.equal(job.result.crawl.visited, 3);
    assert.equal(job.result.passed, false);
    assert.equal(job.result.report.results.mobile.html, undefined);
    const second = (await call("/jobs", "POST", body)).body;
    assert.equal((await call("/jobs/" + second.id, "DELETE")).status, 200);
    assert.equal((await call("/jobs/" + second.id)).status, 404);
    while ((await call("/health")).body.busy) await sleep(200);
  },
);
test("agent CLI works outside the project", { timeout: 120000 }, async (t) => {
  const target = demo().listen(0, "127.0.0.1");
  await once(target, "listening");
  t.after(() => target.close());
  const proc = spawn(
    process.execPath,
    [
      fileURLToPath(new URL("./agent.js", import.meta.url)),
      "127.0.0.1:" + target.address().port,
      "--domain",
      "sample.test",
      "--device",
      "desktop",
    ],
    { cwd: tmpdir() },
  );
  t.after(() => { if (proc.exitCode === null) proc.kill(); });
  let out = "";
  proc.stdout.on("data", (chunk) => (out += chunk));
  proc.stderr.on("data",chunk=>process.stderr.write(chunk));
  const [code] = await once(proc, "close");
  assert.equal(code, 1, out.slice(0, 100));
  assert.equal(JSON.parse(out).crawl.visited, 3);
});
