import { fork } from "node:child_process";
import { once } from "node:events";
import puppeteer from "puppeteer-core";
import { Launcher } from "chrome-launcher";
import assert from "node:assert/strict";
const server = fork(new URL("./server.js", import.meta.url), [], {
  env: { ...process.env, PORT: "0" },
});
let browser;
try {
  const [{ url }] = await once(server, "message", {
    signal: AbortSignal.timeout(20000),
  });
  browser = await puppeteer.launch({
    executablePath: process.env.CHROME_PATH || Launcher.getInstallations()[0],
    pipe: true,
  });
  const p = await browser.newPage();
  p.on("pageerror", (e) => console.log(e.message));
  await p.goto(url);
  await p.click("#help");
  assert.ok(await p.$("dialog[open]"));
  await p.click("#close");
  assert.ok(
    await p.evaluate(() =>
      [...document.images].every((i) => i.naturalWidth > 0),
    ),
  );
  await p.click(".interactive summary");
  await p.type("#paths", "/about");
  await p.select("#scope", "single");
  assert.ok(await p.$("#routes[hidden]"));
  await p.select("#scope", "site");
  await p.click(".interactive summary");
  await p.click("#demo");
  await p.waitForFunction(
    () =>
      !document.querySelector("#report").hidden ||
      (document.querySelector("#status").innerText &&
        !document.querySelector("#cancel")),
    { timeout: 80000 },
  );
  const result = await p.evaluate(
    () =>
      document.querySelector("#report").innerText ||
      document.querySelector("#status").innerText,
  );
  console.log(result.slice(0, 650));
  assert.match(result, /Performance/);
  assert.doesNotMatch(result, /Local URL references\s+\d+ found/);
  assert.equal(await p.$$eval(".scores svg", (els) => els.length), 4);
  assert.ok(await p.$("#full"));
  await p.evaluate(() => {
    const create = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (blob) => {
      window.exported = blob;
      return create(blob);
    };
    HTMLAnchorElement.prototype.click = function () {
      window.exportName = this.download;
    };
  });
  await p.click("#full");
  assert.equal(
    await p.evaluate(() => window.exportName),
    "launchcheck-mobile.html",
  );
  assert.ok(
    await p.evaluate(async () =>
      (await window.exported.text()).includes("lighthouseVersion"),
    ),
  );
  assert.ok(
    await p.evaluate(
      () => !JSON.parse(localStorage.getItem("audits"))[0].results.mobile.html,
    ),
  );
  assert.ok(await p.$(".finding"));
  assert.ok(await p.$(".resource"));
  assert.equal(await p.$$eval(".pageItem", (els) => els.length), 3);
  await p.select("#pageFilter", "broken");
  assert.match(await p.$eval("#pageList", (e) => e.innerText), /missing/);
  await p.click('[data-tab="0"]');
  await p.type("#filter", "Social previews");
  assert.match(await p.$eval("#detail", (e) => e.innerText), /og:title/);
  await p.click('[data-tab="2"]');
  assert.ok(await p.$('[data-pane="2"]:not([hidden]) .resource'));
  await p.click('[data-tab="3"]');
  assert.match(
    await p.$eval('[data-pane="3"]', (e) => e.innerText),
    /Launchcheck sample/,
  );
  await p.click('[data-tab="0"]');
  assert.equal(
    await p.evaluate(() =>
      localStorage.getItem("audits").includes("<!doctype html>"),
    ),
    false,
  );
  await p.click("[data-device=desktop]");
  assert.match(await p.$eval("#full", (e) => e.textContent), /desktop/);
  await p.reload();
  await p.click(".entry");
  await p.setViewport({ width: 375, height: 800 });
  console.log(
    await p.evaluate(() => [
      document.body.scrollWidth,
      document.querySelectorAll(".check").length,
    ]),
  );
  assert.equal(await p.evaluate(() => document.body.scrollWidth), 375);
  await p.click("#clear");
  assert.equal(await p.$(".entry"), null);
} finally {
  server.kill();
  await browser?.close();
}
