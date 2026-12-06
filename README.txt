The Kaphi Solutions Website

Run locally (requires Node.js):
1. Open a terminal in this folder.
2. Run: node preview.cjs
3. Open: http://127.0.0.1:4174/

Deploy the repository root, including dist (the website) and api (brochure submission). The root vercel.json points Vercel to dist, so keep the Vercel project Root Directory set to the repository root. No package installation is required. The local preview also handles the brochure API.

Deployment notes:
- Deploy the repository root to Vercel; its root vercel.json sets dist as the output directory and adds production hardening headers and CDN-friendly cache settings. Push this configuration and redeploy after importing the repository.
- The dist folder includes the static website and custom 404 page.
- Homepage videos are served from this repository's Git LFS media endpoint because Vercel deploys Git LFS pointer files instead of the video bytes. Update those media URLs if the repository or asset location changes.
- The local preview server also applies security headers and sensible cache lifetimes for HTML versus immutable assets.
- The brochure popup requires name, email, phone and agreement to private storage/follow-up; business is optional. The server forwards fields to the supplied Google Apps Script deployment and starts the download only after an explicit success response. A browser-local preference prevents automatic reopening after success; it contains no contact details. Email delivery is not configured.
- The contact form prepares an enquiry in WhatsApp. Review the message and choose whether to send it; details are not stored by the website. Phone and WhatsApp contact links remain available.
- This connection uses the Apps Script web app, so no Google service-account key is needed in Vercel. The supplied deployment URL is configured server-side in api/brochure-leads.mjs; GOOGLE_APPS_SCRIPT_URL can optionally override it.
- The canonical URLs, social metadata, sitemap and structured data use the confirmed public domain https://www.thekaphisolutions.com/.
- Google Analytics is not enabled because no GA4 Measurement ID was provided. Verify the final domain in Search Console (DNS verification is suitable) after deployment.

Search engine structured data:
- Edit dist/schema.jsonld to maintain the business name, genuine alternate names, contact information and public website URL. Keep these details consistent with the visible website and company listings.
- Run node sync-schema.cjs after changing the schema, then node verify.cjs. This embeds JSON-LD directly in the page HTML; the separate file alone is not enough for Google to read a page's structured data.
- The preferred site name is The Kaphi Solutions, with Kaphi Solutions as the shorter website-name alternative. The business record contains ten owner-requested name, spacing and spelling variants in alternateName. The typo variants are configured aliases, not verified search-query data or a promise of ranking for those spellings. Google may ignore variants that it does not recognize as genuine business names.
- Deploy the updated files, submit https://www.thekaphisolutions.com/sitemap.xml in Google Search Console, and request indexing of the home page. Schema helps identify the business; it does not guarantee a search position or a match for every misspelling.
- References: https://developers.google.com/search/docs/appearance/site-names and https://developers.google.com/search/docs/appearance/structured-data/organization

Local search and Business Profile:
- The correct Nagarbhavi PIN confirmed by the owner is 560072. Keep this consistent in the website, Google Business Profile and company listings.
- The public Maps listing is The Kaphi Solutions, with category Coffee machine supplier. The structured data links this same listing and its map coordinates to the company website.
- In Google Business Profile, correct the address PIN to 560072, add the public phone +91 80507 19520 if missing, confirm the website is https://www.thekaphisolutions.com/, and complete accurate hours and business information. These account settings cannot be changed by deploying website code.
- Use the real business name The Kaphi Solutions. Keep category and service details in their own fields. The home, machines and products pages target the brand, coffee equipment and beverages in Bengaluru with descriptive text and page titles.
- Search Console and Business Profile performance data are needed to measure visibility for the three brand searches separately from coffee-equipment and beverage searches. Rankings vary by relevance, distance and prominence; first place for everyone cannot be promised.
- Google guidance: https://support.google.com/business/answer/7091 and https://support.google.com/business/answer/3038177

Brochure lead integration:
- The supplied Apps Script web app was updated to Version 2 on 6 December 2026. A test lead was saved through the website API and visually confirmed in the private Brochure leads tab. See APPS-SCRIPT-SETUP.txt for maintenance details; integrations/google-apps-script/Code.gs contains the deployed source and confirmed sheet ID.
- Keep the Google Sheet's General access Restricted and invite only the company accounts that need lead access. The website API accepts submissions and has no operation to read stored leads.
- Run node verify.cjs and node --test tests/brochure-leads.test.mjs tests/brochure-popup.test.mjs tests/apps-script.test.mjs. Tests use simulated Google responses and do not send lead data to Google.
- The provided Apps Script implementation deduplicates retries by request ID. An older script that ignores this field may add another row after a timeout and manual retry.
