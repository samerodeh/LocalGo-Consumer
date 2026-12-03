const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../../src/lib/authDeepLink.ts'), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const parsedModule = {};
vm.runInNewContext(code, { exports: parsedModule, URLSearchParams });

test('social callback reads a PKCE code from the URL query', () => {
  const parsed = parsedModule.parseAuthLink('localgo://auth-callback?code=one-time-code');
  assert.equal(parsed.code, 'one-time-code');
  assert.equal(parsed.accessToken, undefined);
});

test('legacy recovery link still reads tokens from the URL fragment', () => {
  const parsed = parsedModule.parseAuthLink('localgo://reset-password#access_token=a&refresh_token=r&type=recovery');
  assert.equal(parsed.accessToken, 'a');
  assert.equal(parsed.refreshToken, 'r');
  assert.equal(parsed.type, 'recovery');
});
