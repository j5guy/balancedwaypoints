// Runs every test/*.test.js with Node's built-in test runner. Listing the files here (instead of passing
// a folder or a glob to `node --test`) behaves the same on every Node version and on Windows.
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'test');
const files = fs.readdirSync(dir).filter(f => f.endsWith('.test.js')).sort().map(f => path.join(dir, f));
if (!files.length) {
    console.error('No tests found in test/');
    process.exit(1);
}

// The tests exercise code that reads the session secret; give it a throwaway one so no .env is needed.
const env = { ...process.env, sessionSecret: process.env.sessionSecret || 'test-only-secret-'.padEnd(48, 'x'), NODE_ENV: 'test' };
// `--coverage` (npm run test:coverage, used by CI) prints Node's built-in per-file coverage table after the run.
const coverage = process.argv.includes('--coverage') ? ['--experimental-test-coverage'] : [];
const result = spawnSync(process.execPath, ['--test', ...coverage, ...files], { stdio: 'inherit', env });
process.exit(result.status === null ? 1 : result.status);
