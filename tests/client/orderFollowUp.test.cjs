const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const filename = path.join(__dirname, '../../src/lib/orderFormat.ts');
const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const moduleForTest = { exports: {} };
new Function('module', 'exports', code)(moduleForTest, moduleForTest.exports);
const { needsDriverFollowUp, needsPickupFollowUp, statusPresentation } = moduleForTest.exports;

test('accepted order flags a missing pickup update after two hours', () => {
  const acceptedAt = '2026-12-09T12:00:00.000Z';
  const order = { deliveryStatus: 'accepted', acceptedAt };
  const accepted = Date.parse(acceptedAt);
  assert.equal(needsPickupFollowUp(order, accepted + 2 * 60 * 60 * 1000 - 1), false);
  assert.equal(needsPickupFollowUp(order, accepted + 2 * 60 * 60 * 1000), true);
  assert.equal(needsPickupFollowUp({ ...order, deliveryStatus: 'picked_up' }, accepted + 3 * 60 * 60 * 1000), false);
  assert.equal(needsPickupFollowUp({ ...order, acceptedAt: null }, accepted + 3 * 60 * 60 * 1000), false);
});

test('stale accepted order uses a truthful status label', () => {
  const order = { deliveryStatus: 'accepted', acceptedAt: '2020-01-01T00:00:00.000Z' };
  assert.equal(statusPresentation(order).label, 'Awaiting pickup update');
});

test('paid order without a driver gets follow-up after two hours', () => {
  const placedAt = '2026-12-09T12:00:00.000Z';
  const order = { status: 'Placed', paymentIntentID: 'pi_paid',
    deliveryStatus: 'available', placedAt };
  const placed = Date.parse(placedAt);
  assert.equal(needsDriverFollowUp(order, placed + 2 * 60 * 60 * 1000 - 1), false);
  assert.equal(needsDriverFollowUp(order, placed + 2 * 60 * 60 * 1000), true);
  assert.equal(needsDriverFollowUp({ ...order, deliveryStatus: 'accepted' }, placed + 3 * 60 * 60 * 1000), false);
  assert.equal(needsDriverFollowUp({ ...order, paymentIntentID: 'pi_demo_1' }, placed + 3 * 60 * 60 * 1000), false);
  assert.equal(statusPresentation({ ...order, placedAt: '2020-01-01T00:00:00Z' }).label,
    'Awaiting driver update');
});
