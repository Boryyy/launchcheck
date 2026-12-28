import { randomUUID } from "node:crypto";
import { prepare, runAgent } from "./agent-core.js";
const jobs = new Map();
export async function api(req, res, lock) {
  const reply = (status, value) => {
    if (!res.destroyed)
      res
        .writeHead(status, {
          "Content-Type": "application/json; charset=utf-8",
        })
        .end(JSON.stringify(value));
  };
  const token = process.env.LAUNCHCHECK_API_TOKEN;
  if (req.headers.origin || req.headers["sec-fetch-site"])
    return reply(403, { error: "Use a local non-browser client." });
  if (token && req.headers.authorization !== "Bearer " + token)
    return reply(401, { error: "Bearer token required." });
  const path = req.url.slice("/api/v1".length);
  if (req.method === "GET" && path === "/health")
    return reply(200, { service: "Launchcheck", version: 1, busy: lock.busy });
  const match = path.match(/^\/jobs\/([a-f0-9-]+)$/);
  if (match) {
    const job = jobs.get(match[1]);
    if (!job) return reply(404, { error: "Unknown or expired job." });
    if (req.method === "GET") return reply(200, job.data);
    if (req.method === "DELETE") {
      job.control.abort();
      jobs.delete(match[1]);
      return reply(200, { status: "deleted" });
    }
  }
  if (req.method !== "POST" || !["/audit", "/jobs"].includes(path))
    return reply(404, { error: "Unknown API route." });
  if (req.headers["content-type"]?.split(";")[0].trim() !== "application/json")
    return reply(415, { error: "Send application/json." });
  let input;
  try {
    let raw = "";
    req.setEncoding("utf8");
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 16384)
        return reply(413, { error: "Request exceeds 16 KiB." });
    }
    input = prepare(JSON.parse(raw));
  } catch (e) {
    return reply(400, { error: e.message });
  }
  if (lock.busy)
    return reply(409, { error: "Another audit is running. Retry later." });
  lock.busy = true;
  const control = new AbortController();
  const asyncJob = path === "/jobs";
  const id = randomUUID();
  const data = { id, status: "running", progress: "Starting" };
  try {
    if (asyncJob) {
      if (jobs.size >= 5) jobs.delete(jobs.keys().next().value);
      jobs.set(id, { data, control });
      reply(202, { ...data, poll: "/api/v1/jobs/" + id });
    } else res.on("close", () => control.abort());
    data.result = await runAgent(
      input,
      (message) => {
        data.progress = message;
      },
      control.signal,
    );
    data.status = "completed";
    if (!asyncJob) reply(200, data.result);
  } catch (e) {
    data.status = "failed";
    data.error = e.message;
    if (!asyncJob) reply(500, { error: e.message });
  } finally {
    lock.busy = false;
    delete data.progress;
    if (asyncJob) setTimeout(() => jobs.delete(id), 15 * 60 * 1000).unref();
  }
}
