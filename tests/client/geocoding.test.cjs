const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function loadGeocoding(features, urls) {
  const filename = path.join(__dirname, '../../src/lib/geocoding.ts');
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText;
  const postal = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '../../src/lib/postalCode.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText, { exports: postal });
  const exports = {};
  vm.runInNewContext(code, {
    exports,
    require: () => postal,
    URLSearchParams,
    AbortController,
    setTimeout,
    clearTimeout,
    fetch: async (url) => {
      urls.push(url);
      return { ok: true, json: async () => ({ features }) };
    },
  });
  return exports;
}

const feature = (city, housenumber, street, postcode, longitude = -73.554142) => ({
  geometry: { coordinates: [longitude, 45.5088382] },
  properties: { city, housenumber, street, postcode, state: 'Quebec' },
});

test('autocomplete returns only precise Montreal addresses and removes duplicates', async () => {
  const urls = [];
  const geocoding = loadGeocoding([
    feature('Montreal', '275', 'Rue Notre-Dame Est', 'H2Y 1G8'),
    feature('Thetford Mines', '275', 'Rue Notre-Dame Est', 'G6G 4Y2'),
    feature('Montréal', '275', 'Rue Notre-Dame Est', 'H2Y 1G8'),
    feature('Montreal', undefined, 'Rue Notre-Dame Est', 'H2Y 1G8'),
    feature('Montreal', '275', 'Rue Notre-Dame Est', 'H2Y 3B3'),
  ], urls);

  const results = await geocoding.searchAddresses('275 Rue Notre-Dame Est');
  assert.equal(results.length, 2);
  assert.deepEqual(Array.from(results, (result) => result.postalCode), ['H2Y 1G8', 'H2Y 3B3']);
  const url = new URL(urls[0]);
  assert.equal(url.searchParams.get('countrycode'), 'CA');
  assert.ok(url.searchParams.get('bbox'));
  assert.equal(url.searchParams.get('q'), '275 Rue Notre-Dame Est');
});

test('reverse lookup skips non-Montreal places and street centroids', async () => {
  const urls = [];
  const geocoding = loadGeocoding([
    feature('Laval', '275', 'Rue Notre-Dame Est', 'H7A 1A1'),
    feature('Montreal', undefined, 'Rue Notre-Dame Est', ''),
    feature('Montreal', '275', 'Rue Notre-Dame Est', 'H2Y 1G8'),
  ], urls);
  const result = await geocoding.reverseGeocode(45.5088382, -73.554142);
  assert.equal(result.addressLine, '275 Rue Notre-Dame Est');
  assert.equal(result.city, 'Montreal');
  const url = new URL(urls[0]);
  assert.equal(url.searchParams.get('layer'), 'house');
  assert.equal(url.searchParams.get('radius'), '0.1');
});
