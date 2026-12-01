const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const root = path.join(__dirname, 'dist');
const schema = JSON.parse(fs.readFileSync(path.join(root, 'schema.jsonld'), 'utf8'));
const website = schema['@graph'].find(node => node['@type'] === 'WebSite');
const business = schema['@graph'].find(node => node['@type'] === 'LocalBusiness');
assert.ok(website && business, 'The schema must describe the website and business.');
const site = new URL(website.url);
assert.equal(site.protocol, 'https:', 'Use the public HTTPS website URL.');
assert.equal(site.pathname, '/', 'The website URL must point to the home page.');
assert.equal(business.url, site.href, 'The business and website must use the same URL.');
assert.equal(website.publisher['@id'], business['@id'], 'The publisher must identify the same business.');

// Emit real inline JSON-LD. An external script src alone does not embed structured data.
const serialized = JSON.stringify(schema, null, 2).replace(/</g, '\\u003c');
const block = `<script id="business-schema" type="application/ld+json">\n${serialized}\n</script>`;
const oldOrigins = new Set();
let pages = 0;
for (const file of fs.readdirSync(root).filter(file => file.endsWith('.html'))) {
  const filename = path.join(root, file);
  let html = fs.readFileSync(filename, 'utf8');
  const canonical = html.match(/<link rel="canonical" href="([^"]+)">/);
  if (!canonical) continue; // Keep the noindex 404 page unchanged.
  const oldOrigin = new URL(canonical[1]).origin;
  oldOrigins.add(oldOrigin);
  html = html.replaceAll(oldOrigin, site.origin);
  html = html.replace(/<script id="business-schema" type="application\/ld\+json">[\s\S]*?<\/script>\r?\n?/g, '');
  html = html.replace(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g, (match, json) => {
    const data = JSON.parse(json);
    if (!Array.isArray(data['@graph'])) return match;
    const filtered = data['@graph'].filter(node => ![business['@id'], website['@id']].includes(node['@id']));
    if (filtered.length === data['@graph'].length) return match;
    data['@graph'] = filtered;
    return `<script type="application/ld+json">${JSON.stringify(data, null, 2).replace(/</g, '\\u003c')}</script>`;
  });
  assert.ok(html.includes('</head>'), `${file}: missing head element`);
  html = html.replace('</head>', () => `${block}\n</head>`);
  if (fs.readFileSync(filename, 'utf8') !== html) fs.writeFileSync(filename, html);
  pages++;
}
for (const file of ['robots.txt', 'sitemap.xml']) {
  const filename = path.join(root, file);
  const before = fs.readFileSync(filename, 'utf8');
  let content = before;
  for (const origin of oldOrigins) content = content.replaceAll(origin, site.origin);
  if (content !== before) fs.writeFileSync(filename, content);
}
console.log(`Embedded business schema in ${pages} pages; canonical URLs and sitemap use ${site.origin}.`);
