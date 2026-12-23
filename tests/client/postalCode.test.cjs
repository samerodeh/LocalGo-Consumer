const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../../src/lib/postalCode.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const lib = {};
vm.runInNewContext(code, { exports: lib });
const { formatPostalCode: f, isPostalCode, postalCodeHint } = lib;

test('postal codes are capitalised and spaced however they are typed or pasted', () => {
  for (const raw of ['h3h2j7', 'H3H 2J7', ' h3h-2j7 ', 'H3H2J7999']) assert.equal(f(raw), 'H3H 2J7');
  assert.equal(f('H3H '), 'H3H');
});

test('a letter is refused where a number belongs, and the reverse', () => {
  assert.equal(f('3'), '');
  assert.equal(f('HH'), 'H');
  assert.equal(f('H33'), 'H3');
  assert.equal(f('H3HJ'), 'H3H');
  assert.equal(f('H3H 22'), 'H3H 2');
  assert.equal(f('H3H 2JJ'), 'H3H 2J');
});

test('only Quebec codes and real postal letters are accepted', () => {
  assert.equal(f('M'), '');
  assert.equal(f('H3O'), 'H3');
  assert.equal(isPostalCode('H3H 2J7'), true);
  for (const bad of ['', 'H3H', 'H3H2J7', 'h3h 2j7', 'M5V 2T6']) assert.equal(isPostalCode(bad), false);
  assert.equal(postalCodeHint('H'), 'Next is a number.');
  assert.equal(postalCodeHint('H3'), 'Next is a letter.');
  assert.equal(postalCodeHint('H3H 2J7'), null);
});
