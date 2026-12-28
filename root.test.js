import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localFiles } from "./extras.js";

test("custom web root checks filenames without including file contents", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "launchcheck-"));
  const old = process.env.LAUNCHCHECK_ROOT;
  t.after(async () => {
    if (old === undefined) delete process.env.LAUNCHCHECK_ROOT;
    else process.env.LAUNCHCHECK_ROOT = old;
    await rm(root, { recursive: true, force: true });
  });
  process.env.LAUNCHCHECK_ROOT = root;
  await writeFile(join(root, ".env"), "dummy-value");
  await writeFile(join(root, ".htaccess"), "Options -Indexes");
  const checks = [];
  await localFiles("http://localhost:8080", (...args) => checks.push(args));
  assert.equal(
    checks.find(([title]) => title === "Document root files")[1],
    "warn",
  );
  assert.match(JSON.stringify(checks), /-Indexes/);
  assert.doesNotMatch(JSON.stringify(checks), /dummy-value/);
});
