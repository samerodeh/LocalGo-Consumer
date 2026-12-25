// Publishes an over-the-air update: node scripts/publish-update.cjs <preview|production>
// Uses the same EXPO_PUBLIC_ values as that build profile in eas.json, so an
// update can never point phones at a different server from the one they were built for.
// Only for JavaScript and image changes. A change to native packages, app.json
// plugins, permissions or icons needs a new "version" in app.json and a new build.
const { spawnSync, execSync } = require('node:child_process');
const { existsSync, readFileSync } = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const name = process.argv[2];
const profile = JSON.parse(readFileSync(path.join(root, 'eas.json'), 'utf8')).build[name];
if (!profile?.channel) { console.error(`No update channel for "${name}" in eas.json.`); process.exit(1); }

const git = (args) => execSync(`git ${args}`, { cwd: root, encoding: 'utf8' }).trim();
if (git('status --porcelain')) { console.error('This copy has unsaved changes. Commit them first.'); process.exit(1); }
if (['.env', '.env.local', '.env.production', '.env.production.local'].some((f) => existsSync(path.join(root, f)))) {
  console.error('This copy has a local .env file, which could leak test settings into the update. Use the clean copy.');
  process.exit(1);
}

const message = git('log -1 --format=%h-%s').replace(/[^\w .,-]/g, '').slice(0, 120);
const args = ['--yes', 'eas-cli@latest', 'update', '--channel', profile.channel, '--environment', profile.environment ?? name,
  '--platform', 'android', '--message', `"${message}"`, '--non-interactive'];
if (process.env.DRY_RUN) { console.log(args.join(' '), profile.env); process.exit(0); }
const run = spawnSync('npx', args, { cwd: root, stdio: 'inherit', shell: true, env: { ...process.env, ...profile.env } });
process.exit(run.status ?? 1);
