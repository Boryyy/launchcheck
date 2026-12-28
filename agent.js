import { parseArgs } from "node:util";
import { prepare, runAgent } from "./agent-core.js";

const usage =
  "node agent.js <local-url> [--domain example.com] [--single] [--deep] [--limit 100] [--device mobile|desktop|both] [--runs 1|3|5] [--threshold 90] [--full] [--waitMs 0] [--paths '/ | #menu'] [--external] [--forward]";
const controller = new AbortController();
process.once("SIGINT", () => controller.abort());
try {
  const options = {};
  for (const k of ["single", "deep", "external", "forward", "full", "help"])
    options[k] = { type: "boolean" };
  for (const k of [
    "domain",
    "device",
    "limit",
    "runs",
    "threshold",
    "waitMs",
    "paths",
  ])
    options[k] = { type: "string" };
  const { values, positionals } = parseArgs({
    options,
    allowPositionals: true,
  });
  if (values.help) console.log(usage);
  else {
    if (positionals.length !== 1) throw Error(usage);
    for (const k of ["limit", "runs", "threshold", "waitMs"])
      if (k in values) values[k] = Number(values[k]);
    const { single, ...rest } = values;
    const input = prepare({ ...rest, url: positionals[0], site: !single });
    const result = await runAgent(input, console.error, controller.signal);
    console.log(JSON.stringify(result));
    if (!result.passed) process.exitCode = 1;
  }
} catch (e) {
  console.log(JSON.stringify({ error: e.message }));
  process.exitCode = 2;
}
