// Each entry gives the scope, suggested change and a verification step.
export const guidance = {
  charset: [
    "Document head",
    "Declare UTF-8 at the start of <head>. Save the file as UTF-8 and check that the server sends the same encoding.",
    "View the original HTML response. The declaration should be within the first 1,024 bytes.",
    '<meta charset="utf-8">',
  ],
  "meta-description": [
    "Document head",
    "Write a short description of the specific page. Include what visitors can do or find there.",
    "Inspect the rendered head. Look for one description that matches the visible content.",
    '<meta name="description" content="Describe this page here.">',
  ],
  "document-title": [
    "Document head",
    "Set a distinct page title in the layout or page metadata.",
    "Check the browser tab and the title in the initial response.",
  ],
  "image-alt": [
    "Image markup",
    "Describe the meaning of informative images. Give decorative images an empty alt attribute.",
    "Inspect the accessibility tree to confirm the intended name.",
  ],
  "button-name": [
    "Button markup",
    "Give the button a visible label or an accessible name that describes the action.",
    "Check the button name in the accessibility tree and activate it using a keyboard.",
  ],
  "color-contrast": [
    "Stylesheet",
    "Change the foreground or background color on the affected selectors. Check the actual background behind the text.",
    "Test normal, hover and focus states with the contrast inspector.",
  ],
  label: [
    "Form controls",
    "Connect a visible label to the input with matching for and id values.",
    "Click the label and verify the correct input receives focus.",
  ],
  "unused-javascript": [
    "JavaScript bundles",
    "Split code by route and load nonessential features when used. Start with the largest estimated saving.",
    "Compare transferred bytes and coverage after exercising the main page interactions.",
  ],
  "unused-css-rules": [
    "Stylesheets",
    "Load route-specific styles only where needed. Preserve classes added dynamically.",
    "Check responsive states and compare CSS coverage on a fresh page load.",
  ],
  "unsized-images": [
    "Image markup",
    "Set intrinsic width and height on the image, then scale it responsively with CSS.",
    "Reload with a cold cache and check that surrounding content stays in place.",
  ],
  "render-blocking-insight": [
    "Critical rendering path",
    "Defer noncritical scripts and separate above-the-fold CSS from styles used later.",
    "Check the request waterfall and first paint across several fresh runs.",
  ],
  "image-delivery-insight": [
    "Image assets",
    "Resize images for their rendered dimensions and supply responsive variants with srcset and sizes.",
    "Compare the selected image URL and transferred bytes on mobile and desktop.",
  ],
  "lcp-discovery-insight": [
    "Largest visible element",
    "Make the main image discoverable in the initial HTML. Remove lazy loading from that image.",
    "Check that the request starts early in the waterfall and compare median LCP.",
  ],
  "Page response": [
    "Routing",
    "Check the final path and redirect rules. Make sure this page returns its intended content.",
    "Request the same path again and confirm its final HTTP status.",
  ],
  "Googlebot access": [
    "/robots.txt",
    "If this page should appear in search, adjust the matching Disallow rule for this path. Preserve exclusions for private routes.",
    "Recheck this path and one intentionally excluded path.",
  ],
  "robots.txt": [
    "/robots.txt",
    "Serve a plain text robots file at the origin root. A missing file is acceptable for a site with no restrictions.",
    "Open /robots.txt and check that the server returns the intended rules instead of an HTML fallback.",
  ],
  "Indexing directives": [
    "Document head and HTTP response",
    "For an indexable page remove unintended noindex or none directives from both the robots meta tags and X-Robots-Tag header.",
    "Inspect the initial response and the rendered head after the production configuration loads.",
  ],
  "Canonical URL": [
    "Document head",
    "For a unique page, emit one absolute canonical link using the intended public hostname. Keep a different canonical if this is a deliberate duplicate.",
    "Check the resolved canonical against the preferred URL.",
  ],
  "Main heading": [
    "Page template",
    "Use a clear main heading describing the page and nest section headings underneath. Review multiple main headings in context.",
    "Inspect the rendered heading outline at both viewport sizes.",
  ],
  "Local URL references": [
    "Rendered markup",
    "Replace local absolute URLs in links, forms and assets with relative paths or a configured public base URL.",
    "Rebuild and search rendered markup for loopback addresses and .test hosts.",
  ],
  Sitemap: [
    "Sitemap generator",
    "Generate valid XML with absolute production URLs. Check the Sitemap directive in robots.txt.",
    "Open the declared XML file and verify the intended hostname.",
  ],
  "Page in sitemap": [
    "Sitemap generator",
    "Add this URL if it is canonical, public and intended for discovery.",
    "Confirm the exact URL appears in the correct sitemap.",
  ],
  "Social previews": [
    "Document head",
    "Add the missing Open Graph properties. Use the public canonical URL and a share image accessible without a session.",
    "Inspect the initial HTML, then test the public URL in a share preview.",
  ],
  "Structured data": [
    "JSON-LD scripts",
    "Check each JSON-LD block for trailing commas, unescaped quotes and invalid template output.",
    "Parse each script as JSON and validate the resulting schema separately.",
  ],
  "Directory listing": [
    "Web server",
    "Disable directory browsing for this location and serve the intended index document.",
    "Revisit the directory URL and verify no file list is visible.",
  ],
  "Debug output": [
    "Application configuration",
    "Disable debug rendering in the production configuration. Keep error details in private logs.",
    "Confirm the response no longer contains exception details.",
  ],
  "Document root files": [
    "Public directory",
    "Move private files outside the public directory or exclude them from the deployment artifact. A filename alone does not prove exposure.",
    "Review the deployment output and web server access rules.",
  ],
  "content-security-policy": [
    "Response headers",
    "Inventory required resource origins. Start with a report-only policy and review violations before enforcing it.",
    "Verify the policy on the deployed document and exercise sign-in, embedded content and forms.",
  ],
  "strict-transport-security": [
    "HTTPS deployment",
    "Check whether your hosting provider sets HSTS. Enable it only after verifying reliable HTTPS for the intended scope.",
    "Inspect the HTTPS response on the deployed hostname. The local proxy cannot verify live TLS.",
  ],
  "x-content-type-options": [
    "Response headers",
    "Set correct MIME types before adding nosniff.",
    "Verify stylesheets and scripts still load and inspect the response header.",
    "X-Content-Type-Options: nosniff",
  ],
  "referrer-policy": [
    "Response headers",
    "Choose the referrer information required by your site. The example limits cross-origin details.",
    "Inspect the deployed response and outbound requests.",
    "Referrer-Policy: strict-origin-when-cross-origin",
  ],
};
guidance["Meta description"] = guidance["meta-description"];
guidance["Page title"] = guidance["document-title"];
