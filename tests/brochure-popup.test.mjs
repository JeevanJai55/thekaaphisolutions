import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import vm from 'node:vm';

const script = await readFile(new URL('../dist/brochure-popup.js', import.meta.url), 'utf8');
function popup(fetch) {
  const storage = new Map();
  const fields = new Map(Object.entries({ name: 'Test visitor', email: 'test@example.com', phone: '9876543210', company: '', consent: 'on', website: '' }));
  const element = (initial = {}) => ({ hidden: false, listeners: {}, textContent: '', ...initial,
    addEventListener(type, fn) { this.listeners[type] = fn; }, setAttribute() {}, removeAttribute() {} });
  const submit = element({ textContent: 'Continue to brochure' });
  const error = element({ hidden: true });
  const download = element({ clicks: 0, click() { this.clicks++; }, focus() {} });
  const success = element({ hidden: true, querySelector() { return download; } });
  const close = element();
  const form = element({ valid: true, reportValidity() { return this.valid; }, reset() { this.wasReset = true; },
    querySelector(selector) { return selector.includes('button') ? submit : error; } });
  const dialog = element({ showModal() { this.open = true; }, close() { this.open = false; },
    querySelector(selector) { return selector.includes('success') ? success : close; } });
  vm.runInNewContext(script, {
    document: { querySelectorAll() { return [element()]; }, querySelector(selector) { return selector.includes('dialog') ? dialog : form; } },
    window: { location: { pathname: '/machines.html' }, localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) } },
    FormData: class { get(key) { return fields.get(key); } }, crypto: { randomUUID }, AbortSignal, console, fetch
  });
  return { form, submit, error, success, download, storage, fields, send: () => form.listeners.submit({ preventDefault() {} }) };
}
test('invalid forms do not send details', async () => {
  const ui = popup(() => assert.fail('Must not submit invalid form'));
  ui.form.valid = false;
  await ui.send();
  assert.equal(ui.download.clicks, 0);
});
test('waits for confirmed success, blocks duplicate clicks and stores no contact details', async () => {
  let resolve;
  let calls = 0;
  const ui = popup(async (url, options) => {
    calls++;
    assert.equal(url, '/api/brochure-leads');
    assert.equal(JSON.parse(options.body).consent, true);
    return new Promise(done => { resolve = done; });
  });
  const pending = ui.send();
  assert.equal(ui.submit.disabled, true);
  assert.equal(ui.form.hidden, false);
  assert.equal(ui.download.clicks, 0);
  await ui.send();
  assert.equal(calls, 1);
  resolve({ ok: true, json: async () => ({ ok: true }) });
  await pending;
  assert.equal(ui.form.hidden, true);
  assert.equal(ui.success.hidden, false);
  assert.equal(ui.download.clicks, 1);
  assert.equal(ui.form.wasReset, true);
  assert.deepEqual([...ui.storage], [['kaphi-brochure-download-completed', 'true']]);
});
test('failed saves preserve entered details and reuse the request ID on a retry', async () => {
  const requests = [];
  const ui = popup(async (_, options) => {
    requests.push(JSON.parse(options.body));
    return requests.length === 1 ? { ok: false, json: async () => ({ error: 'Unable to save.' }) }
      : { ok: true, json: async () => ({ ok: true }) };
  });
  await ui.send();
  assert.equal(ui.form.hidden, false);
  assert.equal(ui.form.wasReset, undefined);
  assert.equal(ui.error.textContent, 'Unable to save.');
  assert.equal(ui.download.clicks, 0);
  assert.equal(ui.storage.size, 0);
  assert.equal(ui.submit.disabled, false);
  await ui.send();
  assert.equal(requests[0].requestId, requests[1].requestId);
  assert.equal(ui.download.clicks, 1);
});
test('editing details creates a different request ID', async () => {
  const ids = [];
  const ui = popup(async (_, options) => { ids.push(JSON.parse(options.body).requestId); return { ok: false, json: async () => ({}) }; });
  await ui.send();
  ui.fields.set('company', 'Changed business');
  await ui.send();
  assert.notEqual(ids[0], ids[1]);
});
test('network errors and ambiguous responses never start a download', async () => {
  for (const fetch of [async () => { throw new TypeError('Failed to fetch'); },
    async () => ({ ok: false, json: async () => { throw new SyntaxError('HTML'); } }),
    async () => ({ ok: true, json: async () => ({}) })]) {
    const ui = popup(fetch);
    await ui.send();
    assert.equal(ui.download.clicks, 0);
    assert.equal(ui.form.hidden, false);
    assert.equal(ui.storage.size, 0);
    assert.equal(ui.error.hidden, false);
  }
});
