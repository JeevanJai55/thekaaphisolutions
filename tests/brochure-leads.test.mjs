import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';

const valid = { name: '  Test visitor  ', email: 'test@example.com', phone: '+91 98765 43210', company: '=1+1', consent: true, source: '/machines.html', requestId: '00000000-0000-4000-8000-000000000001' };
let sequence = 0;
async function setup(t) {
  const previousFetch = globalThis.fetch;
  const previousError = console.error;
  const previousUrl = process.env.GOOGLE_APPS_SCRIPT_URL;
  delete process.env.GOOGLE_APPS_SCRIPT_URL;
  const logs = [];
  console.error = message => logs.push(message);
  t.after(() => {
    globalThis.fetch = previousFetch;
    console.error = previousError;
    if (previousUrl === undefined) delete process.env.GOOGLE_APPS_SCRIPT_URL;
    else process.env.GOOGLE_APPS_SCRIPT_URL = previousUrl;
  });
  const { default: handler } = await import(`../api/brochure-leads.mjs?test=${++sequence}`);
  return { handler, logs };
}
async function invoke(handler, options = {}) {
  const req = Readable.from([Buffer.from(options.raw ?? JSON.stringify(options.body ?? valid))]);
  req.method = options.method || 'POST';
  req.headers = { host: 'kaphi.example', origin: 'https://kaphi.example', 'content-type': 'application/json', ...options.headers };
  req.socket = { remoteAddress: options.ip || `192.0.2.${++sequence}` };
  if (options.preparsed) req.body = options.body ?? valid;
  const headers = {};
  const res = { statusCode: 200, setHeader(key, value) { headers[key.toLowerCase()] = value; }, end(value) { this.body = JSON.parse(value); } };
  await handler(req, res);
  return { status: res.statusCode, headers, body: res.body };
}

test('stored leads have no public read operation and responses are never cached', async t => {
  const { handler } = await setup(t);
  globalThis.fetch = () => assert.fail('Must not contact Apps Script');
  for (const method of ['GET', 'HEAD', 'OPTIONS', 'PUT', 'DELETE']) {
    const result = await invoke(handler, { method });
    assert.equal(result.status, 405);
    assert.match(result.headers['cache-control'], /no-store/);
    assert.equal(result.headers.allow, 'POST');
  }
});
test('blocks cross-origin and non-JSON submissions', async t => {
  const { handler } = await setup(t);
  globalThis.fetch = () => assert.fail('Must not contact Apps Script');
  for (const headers of [{ origin: undefined }, { origin: 'null' }, { origin: 'https://another.example' }, { 'sec-fetch-site': 'cross-site' }]) {
    assert.equal((await invoke(handler, { headers })).status, 403);
  }
  assert.equal((await invoke(handler, { headers: { 'content-type': 'text/plain' } })).status, 415);
});
test('validates fields, consent, honeypot and request IDs before forwarding', async t => {
  const { handler } = await setup(t);
  globalThis.fetch = () => assert.fail('Must not contact Apps Script');
  for (const change of [{ name: '' }, { name: 'x'.repeat(101) }, { name: 'bad\nname' }, { email: 'invalid' },
    { phone: 'abc' }, { phone: '123' }, { company: 12 }, { consent: false }, { consent: 'true' }, { website: 'spam' }, { requestId: 'invalid' }]) {
    assert.equal((await invoke(handler, { body: { ...valid, ...change } })).status, 400);
  }
});
test('rejects malformed, oversized and invalid parsed bodies', async t => {
  const { handler } = await setup(t);
  globalThis.fetch = () => assert.fail('Must not contact Apps Script');
  for (const raw of ['{', 'null', '[]']) assert.equal((await invoke(handler, { raw })).status, 400);
  assert.equal((await invoke(handler, { raw: 'x'.repeat(9000) })).status, 413);
  assert.equal((await invoke(handler, { preparsed: true, body: { ...valid, extra: 'x'.repeat(9000) } })).status, 413);
});
test('forwards form fields with redirects, keeps personal details out of URLs and responses', async t => {
  const { handler } = await setup(t);
  globalThis.fetch = async (url, options) => {
    assert.equal(url.hostname, 'script.google.com');
    assert.equal(url.search, '');
    assert.ok(url.pathname.includes('AKfycbw3GpLYq8BywjVatJqoylBtXgtP1e3q9b8yk2VHAcQ_UwzI9c7kSW2q02snal4Jswzn'));
    assert.equal(options.redirect, 'follow');
    assert.match(options.headers['Content-Type'], /application\/x-www-form-urlencoded/);
    assert.equal(options.body.get('name'), 'Test visitor');
    assert.equal(options.body.get('phone'), valid.phone);
    assert.equal(options.body.get('company'), '=1+1');
    assert.equal(options.body.get('consent'), 'true');
    assert.equal(options.body.get('requestId'), valid.requestId);
    assert.equal(options.body.get('source'), '/machines.html');
    return Response.json({ result: 'success', row: 2, email: valid.email });
  };
  const result = await invoke(handler, { preparsed: true });
  assert.equal(result.status, 201);
  assert.deepEqual(result.body, { ok: true });
});
test('requires explicit success and rejects the actual Invalid argument: id failure', async t => {
  const { handler, logs } = await setup(t);
  for (const response of [
    { result: 'error', error: 'Error: Invalid argument: id' }, {}, { result: 'pending' },
    { ok: true, result: 'error', error: valid.email }, { success: false, result: 'success' }, []
  ]) {
    globalThis.fetch = async () => Response.json(response);
    const result = await invoke(handler);
    assert.equal(result.status, 502);
    assert.equal(result.body.ok, undefined);
    assert.ok(!JSON.stringify({ result, logs }).includes(valid.email));
  }
  assert.ok(logs.some(line => line.includes('script_spreadsheet_id_invalid')));
});
test('supports common explicit Apps Script success formats', async t => {
  const { handler } = await setup(t);
  for (const response of [{ result: 'success' }, { status: 'success' }, { ok: true }, { success: true }]) {
    globalThis.fetch = async () => Response.json(response);
    assert.equal((await invoke(handler)).status, 201);
  }
});
test('HTML, HTTP failures, timeouts and invalid deployment URLs fail closed', async t => {
  const { handler } = await setup(t);
  for (const fetch of [
    async () => new Response('<html>Sign in</html>'),
    async () => new Response('Unavailable', { status: 503 }),
    async () => { throw new DOMException('Timed out', 'TimeoutError'); }
  ]) {
    globalThis.fetch = fetch;
    assert.equal((await invoke(handler)).status, 502);
  }
  process.env.GOOGLE_APPS_SCRIPT_URL = 'https://another.example/leads';
  globalThis.fetch = () => assert.fail('Must not forward to an unapproved host');
  assert.equal((await invoke(handler)).status, 502);
});
test('limits repeated submissions from one address', async t => {
  const { handler } = await setup(t);
  let writes = 0;
  globalThis.fetch = async () => { writes++; return Response.json({ result: 'success' }); };
  for (let i = 0; i < 5; i++) assert.equal((await invoke(handler, { ip: '192.0.2.1' })).status, 201);
  const result = await invoke(handler, { ip: '192.0.2.1' });
  assert.equal(result.status, 429);
  assert.equal(result.headers['retry-after'], '600');
  assert.equal(writes, 5);
});
