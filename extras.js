import { readFile, readdir, realpath } from "node:fs/promises";
import path from "node:path";

export async function localFiles(local, add) {
  const src = new URL(local);
  const custom = process.env.LAUNCHCHECK_ROOT;
  if (
    !custom &&
    (process.platform !== "win32" ||
      !src.hostname.endsWith(".test") ||
      src.port)
  ) {
    add(
      "Document root",
      "info",
      "Set LAUNCHCHECK_ROOT to the public directory of this project to check filenames.",
    );
    return;
  }
  try {
    let root,
      relative,
      conf = "";
    if (custom) {
      if (!path.isAbsolute(custom)) throw Error();
      root = await realpath(custom);
      relative = path.basename(root);
      if (!relative) throw Error();
      add(
        "Configured document root",
        "info",
        "Using LAUNCHCHECK_ROOT for all audits. Confirm this directory belongs to the selected site: " +
          root,
      );
    } else {
      const home = await realpath("C:/laragon/www");
      conf = await readFile(
        "C:/laragon/etc/apache2/sites-enabled/auto." + src.hostname + ".conf",
        "utf8",
      );
      root = await realpath(conf.match(/^\s*DocumentRoot\s+"([^"]+)"/im)[1]);
      relative = path.relative(home, root);
      if (!relative || relative.startsWith("..") || path.isAbsolute(relative))
        throw Error();
    }
    const files = await readdir(root, { withFileTypes: true });
    const risks = files.filter((f) =>
      /^(\.env($|\.(?!example$|sample$))|\.git$|\.svn$|.*\.(sql|bak|pem|key|pfx|log|zip|sqlite|tar|gz)$)/i.test(
        f.name,
      ),
    );
    add(
      "Document root files",
      risks.length ? "warn" : "pass",
      risks.length
        ? "Check access or move outside the web root · " +
            risks
              .map((f) => f.name)
              .slice(0, 10)
              .join(", ") +
            ". File contents and public access were not tested."
        : "No common sensitive filenames at the top level of " + relative + ".",
    );
    const ht = files.find((f) => f.name === ".htaccess" && f.isFile());
    if (!conf && !ht) return;
    const rules =
      conf +
      "\n" +
      (ht ? await readFile(path.join(root, ht.name), "utf8") : "");
    const indexes =
      rules.match(/^[ \t]*Options[ \t]+[^#\r\n]*\bIndexes\b[^\r\n]*/gim) || [];
    add(
      "Apache directory rules",
      "info",
      indexes.length
        ? "Review these directives and their scope · " + indexes.join(" · ")
        : "No explicit Indexes directive in this virtual host or root .htaccess. Check inherited settings. Use Options -Indexes to disable listings.",
    );
  } catch {
    add(
      "Document root",
      "info",
      "Could not verify the configured document root. File checks skipped.",
    );
  }
}

export async function extras({
  markup: { schemas, missing, title, headings, body },
  read,
  parser,
  valid,
  current,
  headers,
  local,
  add,
}) {
  const llms = await read("/llms.txt");
  const found =
    llms.code === 200 && !/^\s*</.test(llms.text) && llms.text.trim();
  add(
    "llms.txt",
    !found ? "info" : /^#\s+.+/m.test(llms.text) ? "pass" : "warn",
    !found
      ? "Optional Markdown guide not found. This is separate from crawler permissions."
      : "Found · " +
          (llms.text.match(/\]\([^)]+\)/g) || []).length +
          " Markdown links. " +
          (/^#\s+.+/m.test(llms.text) ? "" : "Add a top-level heading."),
  );
  for (const bot of [
    "GPTBot",
    "OAI-SearchBot",
    "ClaudeBot",
    "PerplexityBot",
    "Google-Extended",
  ]) {
    add(
      bot,
      "info",
      !valid
        ? "No verified robots.txt policy"
        : parser.isDisallowed(current.href, bot)
          ? "Disallowed for this path"
          : "Allowed by parsed rules for this path",
    );
  }
  let errors = 0;
  schemas.forEach((text) => {
    try {
      JSON.parse(text);
    } catch {
      errors++;
    }
  });
  add(
    "Structured data",
    errors ? "warn" : schemas.length ? "pass" : "info",
    schemas.length +
      " JSON-LD blocks · " +
      errors +
      " JSON parse errors. Schema eligibility is not tested.",
  );

  add(
    "Social previews",
    missing.length ? "warn" : "pass",
    missing.length
      ? "Missing " + missing.join(", ")
      : "Core Open Graph fields found.",
  );
  const listing =
    /^\s*(index of |directory listing for )/i.test(title) ||
    /^\s*index of /i.test(headings[0] || "");
  add(
    "Directory listing",
    listing ? "fail" : "pass",
    listing
      ? "The requested page looks like a directory index. Disable directory browsing."
      : "No directory index detected on this page. Other folders were not requested.",
  );
  const stack =
    /Fatal error:|Traceback \(most recent call last\)|Stack trace:\s*#0|Whoops, looks like something went wrong/i.test(
      body,
    );
  add(
    "Debug output",
    stack ? "warn" : "pass",
    stack
      ? "Possible stack trace visible. Disable debug output before deployment."
      : "No common stack trace markers on this page.",
  );
  for (const [key, hint] of Object.entries({
    "content-security-policy": "Review a policy for allowed content sources.",
    "strict-transport-security": "Verify HSTS on the live HTTPS host.",
    "x-content-type-options": "Consider nosniff.",
    "referrer-policy": "Review the browser referrer policy.",
  })) {
    add(
      key,
      headers[key] ? "info" : "warn",
      headers[key]
        ? "Header present. Policy strength was not evaluated."
        : "Missing locally. " + hint,
    );
  }
  await localFiles(local, add);
}
