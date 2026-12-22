const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(file) {
  const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../../src', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports, require: () => ({}) });
  return exports;
}

test('a bowl must have fillings; ordinary items are ready as they are', () => {
  const { needsChoices, optionsFor } = load('data/itemOptions.ts');
  const bowl = { id: 'create-your-bowl-500-g' };
  assert.equal(optionsFor(bowl).max, 5);
  assert.equal(optionsFor({ id: 'create-your-bowl-1-kg' }).max, 10);
  assert.equal(needsChoices(bowl, undefined), true);
  assert.equal(needsChoices(bowl, { choices: [], note: 'anything' }), true);
  assert.equal(needsChoices(bowl, { choices: ['Soup'], note: '' }), false);
  assert.equal(needsChoices({ id: 'hummus' }, undefined), false);
});

test('choices and notes become one line that fits the server limit', () => {
  const { requestText, optionsFor } = load('data/itemOptions.ts');
  assert.equal(requestText(undefined), '');
  assert.equal(requestText({ choices: ['Greek Salad', 'Soup'], note: ' no onion ' }), 'Greek Salad, Soup. Note: no onion');
  const longest = [...optionsFor({ id: 'create-your-bowl-1-kg' }).choices].sort((a, b) => b.length - a.length).slice(0, 10);
  assert.ok(requestText({ choices: longest, note: 'x'.repeat(500) }).length <= 600);
});

test('menu photos request the copy that fits the frame', () => {
  const { imageVariant, sizeForWidth } = load('lib/imageVariant.ts');
  const base = 'https://betterresto.s3.us-west-1.wasabisys.com/production/13143/';
  assert.equal(imageVariant(base + 'soup.png', 'small'), base + 'small_soup.png');
  assert.equal(imageVariant(base + 'thumbnail_soup.png', 'small'), base + 'small_soup.png');
  assert.equal(imageVariant(base + 'thumbnail_soup.png', 'full'), base + 'soup.png');
  assert.equal(imageVariant('https://example.com/a.png', 'small'), 'https://example.com/a.png');
  assert.equal(sizeForWidth(40), 'thumb');
  assert.equal(sizeForWidth(104), 'small');
});
