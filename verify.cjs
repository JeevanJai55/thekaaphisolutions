const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

(async () => {
 const root = path.join(__dirname, 'dist');
 let checked = 0;
 for (const file of fs.readdirSync(root).filter(f => f.endsWith('.html'))) {
  const html = fs.readFileSync(path.join(root, file), 'utf8');
  assert.doesNotMatch(html, /[\u2197\u2192]/, `${file}: use the shared right-arrow entity`);
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length, `${file}: duplicate IDs`);
  for (const [, ref] of html.matchAll(/(?:src|href|poster|data-src)="([^"]+)"/g)) {
   if (/^(https?:|tel:|mailto:|#)/.test(ref)) continue;
   const local = decodeURIComponent(ref.split(/[?#]/)[0]);
   if (!local) continue;
   assert.ok(fs.existsSync(path.join(root, local)), `${file}: missing ${local}`);
   checked++;
  }
 }
 const home = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
 assert.ok(home.includes('Better coffee.'));
 assert.equal((home.match(/class="space-card"/g) || []).length, 3);
 assert.equal((home.match(/class="home-product-arrow" aria-hidden="true">&rarr;<\/span>/g) || []).length, 3);
 assert.ok(home.includes('<script src="machine-rail.js"'));
 assert.ok(home.includes('assets/kaphi-equipment-brochure.pdf'));
 assert.ok(home.includes('<script src="brochure-popup.js?v=7" defer></script>'));
 assert.ok(home.includes('<script type="module" src="whatsapp-enquiry.mjs"></script>'));
 assert.ok(home.includes('<form id="enquiry">'));
 assert.ok(home.includes('id="whatsapp-link"'));
 assert.ok(home.includes('<form id="brochure-download-form" method="post">'));
 assert.ok(home.includes('id="brochure-download-phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="40" required'));
 assert.ok(home.includes('name="name"'));
 assert.ok(home.includes('name="email"'));
 const machines = fs.readFileSync(path.join(root, 'machines.html'), 'utf8');
 assert.ok(machines.includes('<script src="brochure-popup.js?v=7" defer></script>'));
 assert.ok(machines.includes('class="text-link brochure-trigger"'));
 assert.ok(machines.includes('<form id="brochure-download-form" method="post">'));
 const businessSchema = JSON.parse(fs.readFileSync(path.join(root, 'schema.jsonld'), 'utf8'));
 assert.equal(businessSchema['@context'], 'https://schema.org');
 const business = businessSchema['@graph'].find(node => node['@type'] === 'LocalBusiness');
 const website = businessSchema['@graph'].find(node => node['@type'] === 'WebSite');
 assert.equal(business.name, 'The Kaphi Solutions');
 assert.equal(website.url, 'https://www.thekaphisolutions.com/');
 assert.equal(website.publisher['@id'], business['@id']);
 for (const file of ['index.html', 'about-us.html', 'products.html', 'machines.html', 'privacy-policy.html']) {
  const html = fs.readFileSync(path.join(root, file), 'utf8');
  assert.ok(!html.includes('kaphi-solutions-complete.jeevanjai55.chatgpt.site'), `${file}: temporary SEO URL remains`);
  const embedded = html.match(/<script id="business-schema" type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(embedded, `${file}: missing inline business schema`);
  assert.deepEqual(JSON.parse(embedded[1]), businessSchema, `${file}: run node sync-schema.cjs`);
  const nodes = [...html.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)]
   .flatMap(match => { const data = JSON.parse(match[1]); return data['@graph'] || [data]; });
  assert.equal(nodes.filter(node => node['@id'] === website['@id']).length, 1, `${file}: conflicting website schemas`);
  assert.equal(nodes.filter(node => node['@id'] === business['@id']).length, 1, `${file}: conflicting business schemas`);
  const canonical = html.match(/<link rel="canonical" href="([^"]+)">/)[1];
  assert.equal(canonical, website.url + (file === 'index.html' ? '' : file));
 }
 for (const file of ['robots.txt', 'sitemap.xml']) {
  const content = fs.readFileSync(path.join(root, file), 'utf8');
  assert.ok(content.includes(website.url), `${file}: public domain missing`);
  assert.ok(!content.includes('chatgpt.site'), `${file}: temporary domain remains`);
 }
 const { buildWhatsAppUrl } = await import('./dist/whatsapp-enquiry.mjs');
 const enquiryUrl = new URL(buildWhatsAppUrl({ interest: 'Coffee & tea', name: '  Asha  ', company: 'Kaphi', message: 'Please share details.' }));
 assert.equal(enquiryUrl.hostname, 'wa.me');
 assert.equal(enquiryUrl.pathname, '/918050719520');
 assert.ok(decodeURIComponent(enquiryUrl.searchParams.get('text')).includes('Name: Asha'));
 assert.ok(decodeURIComponent(enquiryUrl.searchParams.get('text')).includes('Message:\nPlease share details.'));
 assert.ok(fs.existsSync(path.join(__dirname, 'api', 'brochure-leads.mjs')));
 for (const html of [home, machines]) {
  assert.ok(html.includes('name="consent" type="checkbox" required'));
  assert.ok(html.includes('id="brochure-download-error"'));
  assert.ok(!html.includes('details are not sent or saved'));
 }
 const packagedHome = fs.readFileSync(path.join(__dirname, 'update-package', 'dist', 'index.html'), 'utf8');
 assert.ok(packagedHome.includes('<form id="brochure-download-form">'));
 assert.ok(packagedHome.includes('assets/kaphi-equipment-brochure.pdf'));
 console.log(`PASS: all page IDs unique, ${checked} local asset/link references exist, conversion sections present.`);
})().catch(error => { console.error(error); process.exitCode = 1; });
