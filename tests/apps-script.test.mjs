import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../integrations/google-apps-script/Code.gs', import.meta.url), 'utf8');
const valid = { name: 'Test visitor', email: 'test@example.com', phone: '+919876543210', company: '=1+1', consent: 'true', source: '/machines.html', requestId: '00000000-0000-4000-8000-000000000001' };
function app(options = {}) {
  const rows = options.rows ? structuredClone(options.rows) : [];
  let opens = 0;
  const sheet = { getName: () => 'Brochure leads', getLastRow: () => rows.length, setFrozenRows() {},
    getRange(row, column, count, width) {
      const range = {
        setNumberFormat() { return range; },
        setValues(values) { values.forEach((value, index) => { rows[row - 1 + index] = JSON.parse(JSON.stringify(value)); }); return range; },
        getValues() { return Array.from({ length: count }, (_, index) => Array.from({ length: width }, (_, cell) => rows[row - 1 + index]?.[column - 1 + cell] ?? '')); },
        createTextFinder(value) { const finder = { matchEntireCell() { return finder; }, useRegularExpression() { return finder; },
          findNext() { return rows.slice(row - 1, row - 1 + count).some(record => record[column - 1] === value) ? {} : null; } }; return finder; }
      };
      return range;
    }
  };
  const context = vm.createContext({
    SpreadsheetApp: { openById(id) { opens++; assert.equal(id, '1i4gA-dz_Asva1H_kSnVRnpCknhe3HLiJXiqDf52qZWE'); if (options.fail) throw new Error('Private backend failure'); return { getSheetByName: () => rows.length ? sheet : null, insertSheet: () => sheet }; } },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput(text) { return { setMimeType() { return this; }, getContent: () => text }; } },
    LockService: { getScriptLock: () => ({ tryLock: () => options.busy !== true, releaseLock() {} }) },
    Utilities: { getUuid: () => valid.requestId }, console: { error() {} }
  });
  vm.runInContext(source, context);
  return { rows, opens: () => opens, setup: () => context.setupBrochureLeads(),
    get: () => JSON.parse(context.doGet().getContent()),
    post: (data = valid, json = false) => JSON.parse(context.doPost(json
      ? { postData: { type: 'application/json', contents: JSON.stringify(data) } }
      : { parameter: data }).getContent()) };
}
test('public health checks reveal no stored rows and do not open the sheet', () => {
  const instance = app();
  assert.deepEqual(instance.get(), { service: 'Kaphi brochure leads', accepts: 'POST' });
  assert.equal(instance.opens(), 0);
});
test('setup uses the confirmed spreadsheet and preserves tabs with different headers', () => {
  const instance = app();
  instance.setup();
  assert.equal(instance.rows[0].length, 10);
  assert.equal(instance.rows[0][0], 'Lead ID');
  const existing = app({ rows: [['Existing data']] });
  assert.throws(() => existing.setup(), /different headers/);
  assert.deepEqual(existing.rows, [['Existing data']]);
});
test('both form and JSON submissions store the fields and escape formula input', () => {
  for (const json of [false, true]) {
    const instance = app();
    assert.equal(instance.post(valid, json).result, 'success');
    const row = instance.rows[1];
    assert.equal(row[2], valid.name);
    assert.equal(row[3], valid.email);
    assert.equal(row[4], "'" + valid.phone);
    assert.equal(row[5], "'=1+1");
    assert.equal(row[7], 'New');
    assert.ok(Number.isFinite(Date.parse(row[1])));
  }
});
test('a retry with the same request ID does not create another lead', () => {
  const instance = app();
  instance.post();
  const result = instance.post();
  assert.equal(result.result, 'success');
  assert.equal(result.duplicate, true);
  assert.equal(instance.rows.length, 2);
});
test('invalid or non-consenting submissions do not write data', () => {
  const instance = app();
  for (const change of [{ consent: false }, { email: 'invalid' }, { phone: '123' }, { website: 'spam' }, { requestId: 'invalid' }]) {
    assert.equal(instance.post({ ...valid, ...change }).result, 'error');
  }
  assert.equal(instance.rows.length, 0);
});
test('storage failures and lock contention return errors without revealing details', () => {
  for (const options of [{ fail: true }, { busy: true }]) {
    const instance = app(options);
    const result = instance.post();
    assert.equal(result.result, 'error');
    assert.ok(!JSON.stringify(result).includes(valid.email));
    assert.equal(instance.rows.length, 0);
  }
});
