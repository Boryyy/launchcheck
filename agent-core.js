import { audit, settings, categories, metrics } from "./audit.js";

const types = {
  url: "string",
  domain: "string",
  device: "string",
  runs: "number",
  site: "boolean",
  deep: "boolean",
  limit: "number",
  waitMs: "number",
  paths: "string",
  threshold: "number",
  full: "boolean",
  external: "boolean",
  forward: "boolean",
};
export function prepare(body) {
  if (!body || typeof body !== "object" || Array.isArray(body))
    throw Error("Expected a JSON object.");
  for (const [key, value] of Object.entries(body)) {
    if (!Object.hasOwn(types, key) || typeof value !== types[key])
      throw Error("Unsupported option or wrong type: " + key);
  }
  if (!body.url?.trim()) throw Error("Provide url, e.g. http://localhost:3000");
  const { threshold = 90, full = false } = body;
  if (!Number.isInteger(threshold) || threshold < 0 || threshold > 100)
    throw Error("threshold must be an integer from 0 to 100.");
  if (body.site === false && (body.deep || body.paths))
    throw Error("deep and paths require site mode.");
  return {
    opts: settings({
      ...body,
      local: body.url.trim(),
      site: body.site ?? true,
    }),
    threshold,
    full,
  };
}
const named = (keys, values) =>
  Object.fromEntries(keys.map((k, i) => [k, values[i] ?? null]));
export function summarizeReport(report, threshold, full) {
  const pages = report.siteReport?.pages || [];
  const checks = report.checks.filter((c) =>
    ["fail", "warn"].includes(c.state),
  );
  const belowThreshold = [];
  for (const page of pages.length
    ? pages
    : [
        {
          url: report.url,
          scores: Object.fromEntries(
            Object.entries(report.results).map(([k, v]) => [k, v.scores]),
          ),
        },
      ]) {
    for (const [device, s] of Object.entries(page.scores || {}))
      if (s[0] == null || s[0] < threshold)
        belowThreshold.push({ url: page.url, device, performance: s[0] });
  }
  const findings = pages.filter((p) => p.issues.length);
  const remaining = report.siteReport?.remaining || 0;
  const passed =
    !remaining &&
    !belowThreshold.length &&
    !checks.some((c) => c.state === "fail");
  const devices = {};
  for (const [key, value] of Object.entries(report.results)) {
    devices[key] = {
      scores: named(categories, value.scores),
      metrics: named(metrics, value.values),
      warnings: value.warnings,
      findings: value.fixes.length,
      topFindings: value.fixes
        .slice(0, 10)
        .map(({ id, title, value, detail }) => ({
          id,
          title,
          value,
          detail: detail?.slice(0, 400),
        })),
    };
  }
  return {
    passed,
    threshold,
    url: report.local,
    preview: report.url,
    devices,
    checks,
    belowThreshold,
    crawl: report.siteReport
      ? {
          visited: pages.length,
          remaining,
          notes: report.siteReport.notes,
          skipped: report.siteReport.skipped,
          withFindings: findings.length,
          examples: findings
            .slice(0, 20)
            .map(({ url, from, status, steps, issues }) => ({
              url,
              from,
              status,
              steps,
              issues,
            })),
        }
      : null,
    ...(full ? { report } : {}),
  };
}
export async function runAgent({ opts, threshold, full }, progress, signal) {
  return summarizeReport(await audit(opts, progress, signal), threshold, full);
}
