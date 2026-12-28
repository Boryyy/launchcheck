import http from "node:http";
export function demo() {
  return http.createServer((req, res) => {
    const origin = "https://" + req.headers["x-forwarded-host"];
    if (req.url === "/robots.txt")
      return res
        .setHeader("Content-Type", "text/plain")
        .end(
          "User-agent: *\nDisallow: /private\nSitemap: " +
            origin +
            "/sitemap.xml",
        );
    if (req.url === "/sitemap.xml")
      return res
        .setHeader("Content-Type", "application/xml")
        .end(
          '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>' +
            origin +
            "/</loc></url></urlset>",
        );
    if (req.url === "/missing") return res.writeHead(404).end("Not found");
    if (req.url === "/about")
      return res
        .setHeader("Content-Type", "text/html")
        .end(
          '<title>Launchcheck sample</title><h1>About</h1><a href="/missing">Broken sample link</a>',
        );
    res
      .setHeader("Content-Type", "text/html")
      .end(
        '<!doctype html><html lang="en"><title>Launchcheck sample</title><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="canonical" href="' +
          origin +
          '/"><main><h1>Launchcheck sample</h1><p>This page is running on your computer.</p><a href="/about">About</a></main></html>',
      );
  });
}
