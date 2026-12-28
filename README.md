# <img src="logo.svg" width="35" alt=""> Launchcheck

Run mobile and desktop [Lighthouse](https://github.com/GoogleChrome/lighthouse) audits against a local site using its future HTTPS domain. Check indexing rules, canonical links and crawler access before deployment.

![Launchcheck dashboard showing the local URL and production domain fields](docs/dashboard.png)

## Call from another agent

Run `node agent.js http://localhost:3000` for JSON output without starting the dashboard. With the dashboard running, send `{"url":"http://localhost:3000"}` to `POST /api/v1/audit`. See [agent instructions, options and asynchronous jobs](AGENT-API.md).

## Quick start

Install **Node.js 24** and **Google Chrome** on Windows, macOS or Linux. Clone the repository and install the dependencies.

```sh
git clone https://github.com/Boryyy/launchcheck.git
cd launchcheck
npm ci
npm start
```

Open [Launchcheck](http://127.0.0.1:4178/) and select **Run sample**. The sample runs locally. No API key, Apache or Laragon installation is required. On Windows you can also use `Launchcheck.cmd` after installing dependencies.

1. Start your site's production build and enter its local URL, such as `http://localhost:3000/products` or `http://shop.test/products`.
2. Enter the future domain, such as `shop.example.com`. A blank field uses `preview.example`.
3. Choose mobile, desktop or both. With three or five runs, each device shows the complete report from the run with the median performance score.
4. Select **Run audit**. Review metric scores, large transfers and failed requests. Filter the issue list and select a finding to see affected resources, HTML snippets and estimated savings where Lighthouse provides them. Common findings include repair instructions and a verification step.
5. Download the complete Lighthouse HTML report for the selected device before refreshing or running another audit. Only the summary is saved in history. Both HTML and JSON exports can include private details. Check screenshots, URLs and page content before sharing.

![Issue list and selected repair instructions](docs/report1280.png)

[View the mobile report](docs/report375.png)

## Whole website mode

The dashboard starts in **Whole website** mode. The crawler visits the starting URL and domain root, follows rendered same-origin links, and reads up to 40 sitemap files including indexes. Use a dedicated local domain per project. The default limit is 100 URLs, adjustable from 1 to 1,000. The Pages tab lists crawl limits, source pages, redirects, duplicate titles and descriptions, canonical and indexing problems, and broken links. Download CSV for a per-URL summary. The sample intentionally includes a broken link.

The crawler tests trusted local pages, including paths disallowed by robots.txt. It skips common action links, downloads and external destinations. It cannot discover every unlinked route, interactive state, or page behind authentication. Normalized URLs ignore ordinary anchors and common tracking parameters.

By default the starting page gets Lighthouse and the full supplemental checks. Enable **Run Lighthouse on every discovered web page** to collect scores for each distinct final page using the selected device and run count. Only the starting page includes a full HTML report. Open another row in single-page setup to investigate it separately.

Chrome runs scripts before collecting links. Node.js, React, Next.js, PHP and other stacks can serve pages at extensionless URLs. The crawler follows rendered links with href attributes and sitemap entries. It follows #/ and #!/ routes while ignoring ordinary fragment anchors. JSON APIs and downloads do not receive Lighthouse page scores.

### Sign-in and interactive pages

Open **Sign-in and interactive pages** in the dashboard. To test a protected page, enter its URL as the starting page, enable sign-in and run the audit. Sign in with a test account in the temporary Chrome window. Leave the window open, then press **Continue** in Launchcheck within ten minutes. The crawler and Lighthouse share cookies and local storage for that run. Authentication tied to a single tab or an external login provider may not carry over. Check the resulting URL and title. Signed-in summaries are excluded from history. Exports can still contain private data.

In whole-site mode, supply optional paths or click sequences, one per line. Use spaces around each pipe. For example,

    /account
    /#/reports
    / | #menu | [data-tab="products"]

Each sequence starts from a fresh visit. Use up to six unique CSS selectors per sequence. The crawler inspects the resulting state and follows links it reveals. Increase the extra wait for delayed views, up to ten seconds after each navigation or click. In-place states are listed separately and count toward the limit. Lighthouse scores apply to directly loadable URLs. Regular fragment anchors and unlisted controls are not clicked automatically.

Only use trusted test sites and read-only interactions. The crawler blocks form controls and some action labels, but JavaScript can still have side effects. Link discovery blocks cross-origin and non-GET/HEAD requests, which can limit apps that require external APIs or POST-based data fetching.

For the CLI set SITE=1, optionally DEEP=1 and PAGE_LIMIT=100. The CLI defaults to a single page.

## What gets checked

| Area | Coverage |
| --- | --- |
| Lighthouse | Performance, accessibility, best practices, SEO and lab metrics |
| Search | Page status, robots.txt, Googlebot rules, noindex, canonical links, local URLs and sitemap discovery |
| AI discovery | Optional llms.txt and robots rules for GPTBot, OAI-SearchBot, ClaudeBot, PerplexityBot and Google-Extended |
| Sharing | Open Graph fields and JSON-LD parsing |
| Security | Directory listings and debug output on the requested page, selected response headers and optional web root checks |

These are preliminary checks. The tool does not crawl every folder, test public access to sensitive files, or guarantee inclusion in search results.

## How domain simulation works

A temporary browser profile routes the selected HTTPS domain through a loopback proxy to your local server. The proxy preserves the path and query, accepts self-signed upstream TLS and sends forwarded host and protocol headers. The default Host header keeps local virtual hosts working. Enable the production Host option only if your server accepts that domain.

Launchcheck leaves system DNS, trusted certificates and page content unchanged. If your site generates absolute local links, configure its local production build with the intended base URL. When deploying at the root, prefer a dedicated local host over a subfolder like `localhost/project/`. Robots rules are read from the host root.

External browser resources are blocked by default. Enabling them can change performance and send real analytics. Your application can still make server-side requests. Only audit trusted pages that are safe to load repeatedly.

Simulated HTTPS cannot measure production DNS, CDN latency, public certificates or real-user experience. Use **Compare with Google PageSpeed** for a deployed public HTTPS page. That action sends the entered public URL to Google.

## Configuration

Set environment variables before starting the server. Launchcheck binds to IPv4 loopback and keeps the last ten summaries in browser storage. Reports may include URLs, local paths and filenames. Review exports before sharing them.

| Variable | Purpose |
| --- | --- |
| `PORT` | Dashboard port, default 4178. Use the terminal URL for custom ports. |
| `CHROME_PATH` | Absolute path to Chrome or a compatible Chromium executable if automatic detection fails |
| `LAUNCHCHECK_ROOT` | Absolute path to the audited site's public directory. Applies to every audit until the server restarts with a different setting. |
| `PSI_API_KEY` | Optional server-side key for Google PageSpeed comparisons |

### Local file checks

The optional check reviews top-level filenames and Apache Indexes directives. On Windows, default Laragon Apache virtual hosts under `C:/laragon/www` are detected for standard-port .test sites. An explicit web root overrides detection. Restart when switching projects.

**Linux and macOS**

```sh
LAUNCHCHECK_ROOT="$HOME/projects/shop/public" npm start
```

**Windows PowerShell**

```powershell
$env:LAUNCHCHECK_ROOT = 'C:\projects\shop\public'
npm start
```

For Linux installations without browser detection, try `CHROME_PATH=/usr/bin/google-chrome npm start`. On macOS, the usual Chrome executable is `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`. Run the app as a regular user with a working Chrome sandbox.

## Command line and CI

Start the target site first. The dashboard does not need to be running.

```sh
node check.js http://localhost:3000 shop.example.com 90 both 3
```

Arguments are the local URL, domain, minimum performance score, device and runs per device. The last three default to `90`, `both` and `3`. Supported devices are `mobile`, `desktop` and `both`. Choose 1, 3 or 5 runs. Set `EXTERNAL=1` or `FORWARD_HOST=1` to enable the corresponding advanced options.

The command prints JSON to standard output and progress to standard error. It exits with status 1 on an audit error, a failed supplemental check or a performance score below the threshold. Warnings alone do not fail the gate.

## Development

- `npm test` runs the audit and file-check tests with local fixtures.
- `npm run smoke` starts a temporary dashboard and tests the sample, score charts, history and mobile layout in headless Chrome.
- [GitHub Actions](.github/workflows/test.yml) runs both commands on Windows, macOS and Linux.

Keep the lockfile in version control. Exclude local credentials and generated audit reports. If you install under a web server's document root, restrict access to the project files. The included Apache shortcut uses the default dashboard port.
