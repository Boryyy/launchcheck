import { audit, settings } from "./audit.js";
const [local, domain, min = "90", device = "both", runs = "3"] =
  process.argv.slice(2);
if (!local || !domain || !/^([0-9]{1,2}|100)$/.test(min))
  throw Error(
    "Usage: npm run check -- localhost:3000 example.com [minimum] [device] [runs]",
  );
const report = await audit(
  settings({
    local,
    site: process.env.SITE === "1",
    deep: process.env.DEEP === "1",
    limit: Number(process.env.PAGE_LIMIT || 100),
    domain,
    device,
    runs: Number(runs),
    external: process.env.EXTERNAL === "1",
    forward: process.env.FORWARD_HOST === "1",
  }),
  console.error,
);
console.log(JSON.stringify(report, null, 2));
if (
  report.siteReport?.pages.some((p) =>
    Object.values(p.scores || {}).some(
      (s) => s[0] == null || s[0] < Number(min),
    ),
  ) ||
  report.checks.some((c) => c.state === "fail") ||
  Object.values(report.results).some(
    (r) => r.scores[0] == null || r.scores[0] < Number(min),
  )
)
  process.exitCode = 1;
