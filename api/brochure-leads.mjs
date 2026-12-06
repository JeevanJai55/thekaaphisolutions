import { createHash, randomBytes, randomUUID } from 'node:crypto';

const defaultScriptUrl = 'https://script.google.com/macros/s/AKfycbw3GpLYq8BywjVatJqoylBtXgtP1e3q9b8yk2VHAcQ_UwzI9c7kSW2q02snal4Jswzn/exec';
const maxBytes = 8192;
const salt = randomBytes(32);
const attempts = new Map();
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class RequestError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function reply(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

function checkOrigin(req) {
  if (req.headers['sec-fetch-site'] === 'cross-site') throw new RequestError(403, 'Request not allowed.');
  try {
    const origin = new URL(req.headers.origin);
    if (!['http:', 'https:'].includes(origin.protocol) || origin.host !== req.headers.host) throw new Error();
  } catch {
    throw new RequestError(403, 'Request not allowed.');
  }
}

function checkRate(req) {
  // Best-effort per-instance limit. No IP addresses are stored in the sheet or logs.
  const ip = String(req.headers['x-vercel-forwarded-for'] || req.socket?.remoteAddress || 'unknown');
  const key = createHash('sha256').update(salt).update(ip).digest('hex');
  const now = Date.now();
  for (const [entryKey, entry] of attempts) if (entry.until <= now) attempts.delete(entryKey);
  let entry = attempts.get(key);
  if (!entry) {
    if (attempts.size >= 2000) attempts.delete(attempts.keys().next().value);
    entry = { count: 0, until: now + 600000 };
    attempts.set(key, entry);
  }
  if (++entry.count > 5) throw new RequestError(429, 'Too many requests. Please try again in 10 minutes.');
}

async function readBody(req) {
  const tooLarge = () => new RequestError(413, 'Please submit a smaller request.');
  if (Number(req.headers['content-length']) > maxBytes) throw tooLarge();
  let body = req.body;
  if (body === undefined) {
    body = await new Promise((resolve, reject) => {
      const chunks = [];
      let length = 0;
      req.on('data', chunk => {
        length += Buffer.byteLength(chunk);
        if (length > maxBytes) reject(tooLarge());
        else chunks.push(Buffer.from(chunk));
      });
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      req.on('error', reject);
    });
  }
  if (Buffer.isBuffer(body)) body = body.toString('utf8');
  if (typeof body === 'string') {
    if (Buffer.byteLength(body) > maxBytes) throw tooLarge();
    try { body = JSON.parse(body); }
    catch { throw new RequestError(400, 'Please check your details and try again.'); }
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new RequestError(400, 'Please check your details and try again.');
  if (Buffer.byteLength(JSON.stringify(body)) > maxBytes) throw tooLarge();
  return body;
}

function field(value, label, limit, optional = false) {
  if (optional && value === undefined) return '';
  if (typeof value !== 'string') throw new RequestError(400, `Please check your ${label}.`);
  const text = value.trim();
  if ((!optional && !text) || text.length > limit || /[\u0000-\u001f\u007f]/.test(text)) {
    throw new RequestError(400, `Please check your ${label}.`);
  }
  return text;
}

function validate(body) {
  const name = field(body.name, 'name', 100);
  const email = field(body.email, 'email address', 254);
  const phone = field(body.phone, 'phone number', 40);
  const company = field(body.company, 'business name', 120, true);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new RequestError(400, 'Please enter a valid email address.');
  if (!/^[+\d\s().-]+$/.test(phone) || !/^\d{7,15}$/.test(phone.replace(/\D/g, ''))) {
    throw new RequestError(400, 'Please enter a phone number with 7 to 15 digits.');
  }
  if (body.consent !== true) throw new RequestError(400, 'Please agree to private storage and follow-up before continuing.');
  if (body.website) throw new RequestError(400, 'Unable to submit this request.');
  if (body.requestId !== undefined && (typeof body.requestId !== 'string' || !uuidPattern.test(body.requestId))) {
    throw new RequestError(400, 'Please reopen the brochure form and try again.');
  }
  return {
    name, email, phone, company,
    source: ['/', '/index.html', '/machines.html'].includes(body.source) ? body.source : '/',
    consent: 'true', consentVersion: 'brochure-follow-up-v1',
    requestId: body.requestId || randomUUID(), formType: 'brochure'
  };
}

function scriptUrl() {
  const url = new URL(process.env.GOOGLE_APPS_SCRIPT_URL || defaultScriptUrl);
  if (url.protocol !== 'https:' || url.hostname !== 'script.google.com' ||
      !/^\/macros\/s\/[a-zA-Z0-9_-]+\/exec$/.test(url.pathname) || url.search || url.hash || url.username || url.password) {
    throw new Error('invalid_script_url');
  }
  return url;
}

async function saveLead(lead) {
  // URL-encoded fields work with Apps Script's e.parameter. No personal details go into the URL.
  const response = await fetch(scriptUrl(), {
    method: 'POST', redirect: 'follow',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
    body: new URLSearchParams(lead), signal: AbortSignal.timeout(25000)
  });
  if (!response.ok) throw new Error('script_http_error');
  const result = await response.json();
  if (!result || Array.isArray(result) || typeof result !== 'object') throw new Error('unconfirmed_save');
  const status = typeof result.status === 'string' ? result.status.toLowerCase() : '';
  const outcome = typeof result.result === 'string' ? result.result.toLowerCase() : '';
  if (result.ok === false || result.success === false || ['error', 'failed', 'failure'].includes(status) ||
      ['error', 'failed', 'failure'].includes(outcome) || result.error) {
    throw new Error(typeof result.error === 'string' && /invalid argument: id/i.test(result.error)
      ? 'script_spreadsheet_id_invalid' : 'script_rejected');
  }
  if (!(result.ok === true || result.success === true || status === 'success' || outcome === 'success')) {
    throw new Error('unconfirmed_save');
  }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return reply(res, 405, { error: 'Method not allowed.' });
  }
  try {
    checkOrigin(req);
    if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      throw new RequestError(415, 'Please submit your details using the brochure form.');
    }
    checkRate(req);
    await saveLead(validate(await readBody(req)));
    return reply(res, 201, { ok: true });
  } catch (error) {
    if (error instanceof RequestError) {
      if (error.status === 429) res.setHeader('Retry-After', '600');
      return reply(res, error.status, { error: error.message });
    }
    const safeCodes = ['invalid_script_url', 'script_http_error', 'unconfirmed_save', 'script_spreadsheet_id_invalid', 'script_rejected'];
    const code = safeCodes.includes(error.message) ? error.message : 'script_unavailable';
    console.error(`[brochure-leads] ${code}`);
    return reply(res, 502, { error: 'We could not confirm your details were saved. Please try again, or call +91 80507 19520.' });
  }
}
