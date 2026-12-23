const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

test('no app source is left out of the Expo upload', () => {
  const root = path.join(__dirname, '../..');
  const dropped = execFileSync('git', ['ls-files', '-ci', '--exclude-from=.easignore'], { cwd: root, encoding: 'utf8' })
    .split('\n').filter((file) => /^(app|src|assets)\//.test(file));
  assert.deepEqual(dropped, []);
});
