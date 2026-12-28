import { api } from "./api.js";
import http from "node:http";
import { readFile } from "node:fs/promises";
import { audit, settings, categories, summarize } from "./audit.js";
import { demo } from "./demo.js";

const port = Number(process.env.PORT || 4178);
let host = "127.0.0.1:" + port;
const sample = demo().listen(0, "127.0.0.1");
const lock = { busy: false };
let resume;
function loginPrompt(send, signal) {
  const login = (page) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => finish(Error("Sign-in timed out after 10 minutes.")),
        600000,
      );
      const cancel = () =>
        finish(Error("Sign-in window closed or audit cancelled."));
      function finish(error) {
        clearTimeout(timer);
        page.off("close", cancel);
        signal.removeEventListener("abort", cancel);
        resume = undefined;
        if (error) reject(error);
        else resolve();
      }
      resume = () => finish();
      page.once("close", cancel);
      signal.addEventListener("abort", cancel, { once: true });
      send({
        login: true,
        message:
          "Sign in using the temporary Chrome window, then continue here.",
      });
    });
  login.visible = true;
  return login;
}
const files = {
  "/advice.js": ["advice.js", "text/javascript"],
  "/report.js": ["report.js", "text/javascript"],
  "/logo.svg": ["logo.svg", "image/svg+xml"],
  "/geist.woff2": [
    "node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2",
    "font/woff2",
  ],
  "/": ["index.html", "text/html"],
  "/app.js": ["app.js", "text/javascript"],
  "/style.css": ["style.css", "text/css"],
};
const server = http.createServer(async (req, res) => {
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; base-uri 'none'; form-action 'self'; object-src 'none'",
  );
  if (req.headers.host !== host) return res.writeHead(403).end();
  if (req.url.startsWith("/api/v1/")) return api(req, res, lock);
  const send = (data) => res.write(JSON.stringify(data) + "\n");
  const ctrl = new AbortController();
  res.on("close", () => ctrl.abort());
  try {
    if (req.method === "GET" && Object.hasOwn(files, req.url)) {
      const [name, type] = files[req.url];
      if (type === "font/woff2")
        return res
          .writeHead(200, { "Content-Type": type })
          .end(await readFile(new URL(name, import.meta.url)));
      res.setHeader("Content-Type", type + "; charset=utf-8");
      return res.end(
        (await readFile(new URL(name, import.meta.url), "utf8")).replace(
          "__DEMO_PORT__",
          sample.address().port,
        ),
      );
    }
    if (
      req.method !== "POST" ||
      req.headers.origin !== "http://" + host ||
      req.headers["content-type"] !== "application/json"
    )
      return res.writeHead(403).end();
    let raw = "";
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 8192) throw Error("Request too large");
    }
    const body = JSON.parse(raw);
    res.setHeader("Content-Type", "application/x-ndjson");
    if (req.url === "/resume") {
      if (!resume) throw Error("No pending sign-in.");
      resume();
      send({ ok: true });
      return res.end();
    }
    if (req.url === "/audit") {
      const opts = settings(body);
      if (lock.busy) throw Error("Another audit is running. Please wait.");
      lock.busy = true;
      try {
        send({
          report: await audit(
            opts,
            (message) => send({ message }),
            ctrl.signal,
            true,
            loginPrompt(send, ctrl.signal),
          ),
        });
      } finally {
        lock.busy = false;
      }
    } else if (req.url === "/compare") {
      const url = new URL(body.url);
      if (
        url.protocol !== "https:" ||
        url.username ||
        url.password ||
        !url.hostname.includes(".") ||
        /\.(test|local|localhost|invalid|example)$|^127\./.test(url.hostname) ||
        !["mobile", "desktop"].includes(body.device)
      )
        throw Error("Enter a public HTTPS URL.");
      const params = new URLSearchParams({
        url: url.href,
        strategy: body.device,
      });
      for (const id of categories) params.append("category", id);
      if (process.env.PSI_API_KEY) params.set("key", process.env.PSI_API_KEY);
      const r = await fetch(
        "https://www.googleapis.com/pagespeedonline/v5/runPagespeed?" + params,
        { signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(120000)]) },
      );
      if (!r.ok)
        throw Error(
          "Google PageSpeed returned HTTP " +
            r.status +
            (r.status === 429
              ? " · Quota exceeded. Set PSI_API_KEY and restart."
              : " · Check that the page is publicly reachable."),
        );
      send({ google: summarize((await r.json()).lighthouseResult) });
    } else throw Error("Unknown endpoint");
  } catch (e) {
    if (!res.destroyed)
      send({ error: ctrl.signal.aborted ? "Cancelled" : e.message });
  }
  res.end();
});
server.listen(port, "127.0.0.1", () => {
  host = "127.0.0.1:" + server.address().port;
  console.log("Launchcheck is ready at http://" + host);
  process.send?.({ url: "http://" + host });
});
