const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(publish) {
  const store = new Map();
  const AsyncStorage = {
    getItem: async (k) => store.get(k) ?? null,
    setItem: async (k, v) => { store.set(k, v); },
    removeItem: async (k) => { store.delete(k); },
  };
  const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../../src/lib/unsentOrders.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports, require: (name) =>
    name.includes('async-storage') ? { __esModule: true, default: AsyncStorage } : { publishOrderToDispatch: publish } });
  return { ...exports, store };
}
const order = (orderId, extra = {}) => ({ startedAt: 1000, paid: true, input: { orderId, customerId: 'u1', lines: [] }, ...extra });
const EMAIL = 'A@b.ca';

test('a paid order stays saved until the server has it, then is sent once', async () => {
  let online = false; const sent = [];
  const h = load(async (input) => { sent.push(input); return online ? { id: input.orderId, orderNumber: '#LG-1' } : null; });
  await h.saveUnsent(EMAIL, order('o1'));
  const seen = [];
  const run = () => h.resendUnsent(EMAIL, 'u1', 'token', (o, r) => seen.push(r.orderNumber), { now: 2000 });
  await run(); assert.equal(seen.length, 0); assert.equal(h.store.size, 1);
  online = true; await run(); assert.deepEqual(seen, ['#LG-1']); assert.equal(sent[1].accessToken, 'token');
  await run(); assert.equal(sent.length, 2); assert.equal(h.store.size, 0);
});

test('stale, other-account and in-checkout orders are not sent', async () => {
  const sent = [];
  const h = load(async (input) => { sent.push(input.orderId); return { id: input.orderId, orderNumber: null }; });
  await Promise.all([h.saveUnsent(EMAIL, order('old', { startedAt: 0 })), h.saveUnsent(EMAIL, order('busy', { startedAt: h.RESEND_WINDOW_MS })),
    h.saveUnsent(EMAIL, { ...order('other', { startedAt: h.RESEND_WINDOW_MS }), input: { orderId: 'other', customerId: 'u2', lines: [] } }),
    h.saveUnsent(EMAIL, order('unpaid', { startedAt: h.RESEND_WINDOW_MS, paid: false }))]);
  h.checkoutInProgress.add('busy');
  const now = h.RESEND_WINDOW_MS + 1;
  await h.resendUnsent(EMAIL, 'u1', 't', () => {}, { now, paidOnly: true });
  assert.deepEqual(sent, []);
  await h.resendUnsent(EMAIL, 'u1', 't', () => {}, { now });
  assert.deepEqual(sent, ['unpaid']);
  assert.deepEqual(JSON.parse([...h.store.values()][0]).map((o) => o.input.orderId).sort(), ['busy', 'other']);
});
