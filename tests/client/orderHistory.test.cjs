const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../../src/lib/orderHistory.ts'), 'utf8');
const code = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const loaded = { exports: {} };
new Function('module', 'exports', code)(loaded, loaded.exports);
const { fromCloud } = loaded.exports;

const base = {
  id: 'order-1', order_number: '#LG-1234', merchant_id: 'al-taib',
  restaurant_name: 'Al Taib', created_at: '2026-12-09T12:00:00Z',
  delivery_status: 'accepted', accepted_at: '2026-12-09T12:05:00Z',
  pickup_photo_url: null, dropoff_photo_url: null,
  dropoff_address: '2125 Guy St, Montreal', items: ['2× Pizza'],
  receipt_lines: null, items_subtotal_cents: 1100,
  delivery_fee_cents: 500, tip_cents: 225,
  order_total: 18.25, payment_intent_id: 'pi_test',
};

test('new server receipt restores exact verified line and charged total', () => {
  const order = fromCloud({ ...base, receipt_lines: [{ item_id: 'pizza',
    name: 'Pizza', quantity: 2, unit_price_cents: 550, line_total_cents: 1100 }] }, 'a@example.com');
  assert.equal(order.receiptDetailAvailable, true);
  assert.equal(order.items[0].lineTotalCents, 1100);
  assert.equal(order.totalCents, 1825);
  assert.equal(order.acceptedAt, base.accepted_at);
});

test('older server order keeps its total without fabricating item prices', () => {
  const order = fromCloud(base, 'a@example.com');
  assert.equal(order.receiptDetailAvailable, false);
  assert.equal(order.items[0].name, 'Pizza');
  assert.equal(order.items[0].quantity, 2);
  assert.equal(order.totalCents, 1825);
});
