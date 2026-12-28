// Run in Chrome's isolated realm so site scripts cannot replace the DOM helpers.
export function parseSitemap(text) {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  const root = doc.documentElement.localName;
  return {
    valid:
      ["urlset", "sitemapindex"].includes(root) &&
      !doc.querySelector("parsererror"),
    index: root === "sitemapindex",
    locs: Array.from(doc.querySelectorAll("url > loc, sitemap > loc"), (el) =>
      el.textContent.trim(),
    ).filter(Boolean),
  };
}

export function inspectMarkup(raw) {
  const original = document.createElement("template");
  original.innerHTML = raw;
  const robots = (root) =>
    Array.from(
      root.querySelectorAll('meta[name="robots" i],meta[name="googlebot" i]'),
      (el) => el.content,
    );
  return {
    title: document.title.trim(),
    description:
      document.querySelector('meta[name="description" i]')?.content.trim() ||
      "",
    headings: Array.from(document.querySelectorAll("h1"), (el) =>
      el.textContent.trim(),
    ).filter(Boolean),
    directives: [...robots(document), ...robots(original.content)],
    refs: Array.from(document.querySelectorAll("[href],[src],[action]"))
      .flatMap((el) => ["href", "src", "action"].map((k) => el.getAttribute(k)))
      .filter(Boolean),
    schemas: Array.from(
      document.querySelectorAll('script[type="application/ld+json"]'),
      (el) => el.textContent,
    ),
    missing: ["og:title", "og:description", "og:image", "og:url"].filter(
      (key) => !document.querySelector('meta[property="' + key + '"]')?.content,
    ),
    body: document.body?.textContent || "",
  };
}
