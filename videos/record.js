// Usage: node videos/record.js [scene ...]   (no args = all scenes, in file-name order)
//   e.g. node videos/record.js add-account budget-basics
const fs = require('fs');
const path = require('path');
const { run } = require('./lib/record');

(async () => {
    const dir = path.join(__dirname, 'scenes');
    const wanted = process.argv.slice(2);
    const scenes = fs.readdirSync(dir).filter(f => f.endsWith('.js')).map(f => f.replace(/\.js$/, ''))
        .filter(n => !wanted.length || wanted.includes(n));
    if (!scenes.length) throw new Error('No matching scenes');
    let failed = 0;
    for (const n of scenes.sort()) {
        try { await run(require(path.join(dir, n))); } catch (e) { failed++; console.error(e.message); }
    }
    process.exit(failed ? 1 : 0);
})();
