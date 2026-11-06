// Disaster recovery on a brand-new machine: gets the original session secret back out of a site backup file, so the
// backup can be restored and read. Needs the backup file and the recovery passphrase an administrator set under
// Admin > Backups > Disaster recovery before the backup was made (the passphrase is not stored anywhere).
//
// What it does: opens the recovery envelope inside the backup with the passphrase, then writes the secret to
// <secrets folder>/session-secret, keeping the file it replaces next to it. Run it BEFORE restoring, on the machine
// that will run Balanced, then restart the app so it reads the new file.
//
// With Docker (the backup file copied in first):
//   docker compose cp ./balancedwaypoints-backup-site-....json.gz app:/tmp/recover.json.gz
//   docker compose exec app node scripts/recoverSecret.js /tmp/recover.json.gz
//   docker compose restart app
//
// Usage:
//   node scripts/recoverSecret.js <backup.json.gz> [--yes] [--secrets-dir <folder>]
// The passphrase is asked for without echo, or taken from the RECOVERY_PASSPHRASE environment variable.
// If sessionSecret is set as an environment variable (in docker-compose.yml, say), that value wins over the file:
// set the recovered value there instead, or remove the variable.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const readline = require('readline');
const { unwrapSecret, isEnvelope, fingerprint } = require('../services/backup/recoveryEnvelope');

function readEnvelope(file) {
    let dump;
    try {
        dump = JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString('utf8'));
    } catch (err) {
        throw new Error(`${file} is not a readable Balanced Waypoints backup (${err.message})`);
    }
    const envelope = dump && dump.meta && dump.meta.recovery;
    if (!isEnvelope(envelope)) {
        throw new Error('This backup has no recovery envelope. Only site backups made after a recovery passphrase was set carry one; try a newer backup.');
    }
    return envelope;
}

// Writes the recovered secret into the secrets folder. Returns { secretFile, replaced, unchanged }.
function recover({ file, passphrase, secretsDir }) {
    const secret = unwrapSecret(readEnvelope(file), passphrase);
    const secretFile = path.join(secretsDir, 'session-secret');
    fs.mkdirSync(secretsDir, { recursive: true });

    let replaced = null;
    if (fs.existsSync(secretFile)) {
        if (fs.readFileSync(secretFile, 'utf8').trim() === secret) return { secretFile, replaced: null, unchanged: true };
        replaced = `${secretFile}.replaced-${new Date().toISOString().replace(/[:.]/g, '-')}`;
        fs.copyFileSync(secretFile, replaced);
    }
    fs.writeFileSync(secretFile, secret, { mode: 0o600 });
    return { secretFile, replaced, unchanged: false, fingerprint: fingerprint(secret) };
}

function ask(question, { hidden = false } = {}) {
    return new Promise((resolve) => {
        const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: !!process.stdin.isTTY });
        if (hidden) {
            const write = rl._writeToOutput.bind(rl);
            rl._writeToOutput = (text) => { if (!rl.muted) write(text); };
            rl.question(question, (answer) => { rl.close(); process.stdout.write('\n'); resolve(answer); });
            rl.muted = true;
        } else {
            rl.question(question, (answer) => { rl.close(); resolve(answer); });
        }
    });
}

async function main(argv) {
    const args = argv.slice(2);
    const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, name === '--yes' ? 1 : 2) : null; };
    const yes = !!flag('--yes');
    const dirFlag = flag('--secrets-dir');
    const secretsDir = path.resolve(dirFlag ? dirFlag[1] : (process.env.SECRETS_DIR || path.join(__dirname, '..', '.secrets')));
    const file = args[0];
    if (!file) {
        console.error('Usage: node scripts/recoverSecret.js <backup.json.gz> [--yes] [--secrets-dir <folder>]');
        process.exit(2);
    }

    readEnvelope(file); // fail early, before asking for anything
    const passphrase = process.env.RECOVERY_PASSPHRASE || await ask('Recovery passphrase: ', { hidden: true });
    if (!yes && fs.existsSync(path.join(secretsDir, 'session-secret'))) {
        const answer = await ask(`${path.join(secretsDir, 'session-secret')} already exists and will be replaced (a copy is kept). Continue? [y/N] `);
        if (!/^y(es)?$/i.test(answer.trim())) { console.log('Nothing changed.'); return; }
    }

    const result = recover({ file, passphrase, secretsDir });
    if (result.unchanged) {
        console.log('This install already uses that session secret. Nothing to change: restore the backup from Admin > Backups.');
        return;
    }
    console.log(`Session secret recovered and saved to ${result.secretFile}.`);
    if (result.replaced) console.log(`The previous secret was kept as ${result.replaced}.`);
    console.log('Next: restart Balanced (docker compose restart app), then restore this backup from Admin > Backups.');
}

if (require.main === module) {
    main(process.argv).catch((err) => {
        console.error(err.message);
        process.exit(1);
    });
}

module.exports = { recover, readEnvelope };
