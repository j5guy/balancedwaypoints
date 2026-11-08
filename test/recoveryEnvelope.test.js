const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { spawnSync } = require('child_process');
const mongoose = require('mongoose');

// Backups are written under appRoot/backups, so point it at a scratch folder before the service loads.
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-recovery-'));
global.appRoot = scratch;
const OLD = 'secret-of-the-lost-machine-0123456789';
const NEW = 'secret-of-the-new-machine-9876543210';
process.env.sessionSecret = OLD;

const User = require('../models/user');
const Payee = require('../models/payee');
const ownerKeys = require('../utils/ownerKeys');
const { encrypt, decrypt } = require('../utils/secretCrypto');
const { wrapSecret, unwrapSecret, checkPassphrase, fingerprint } = require('../services/backup/recoveryEnvelope');
const backupService = require('../services/backup/backupService');
const { recover } = require('../scripts/recoverSecret');
const adminController = require('../controllers/adminController');
const { fakeRes } = require('./helpers');
const db = require('./dbHelpers');

// Disaster recovery without the session secret: an admin sets a recovery passphrase, site backups carry the secret
// sealed under it, and a brand-new machine gets the secret back from any backup file with that passphrase.

before(async () => { fs.mkdirSync(path.join(scratch, 'backups'), { recursive: true }); await db.connect(); }, { timeout: db.CONNECT_TIMEOUT_MS });
after(async () => { await db.disconnect(); fs.rmSync(scratch, { recursive: true, force: true }); });
beforeEach(async () => { process.env.sessionSecret = OLD; await db.reset(); });

const PASSPHRASE = 'correct horse battery staple';
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const readBackup = (name) => JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(scratch, 'backups', name))).toString('utf8'));

test('the envelope opens with the passphrase and only with it', () => {
    const envelope = wrapSecret(OLD, PASSPHRASE);
    assert.equal(unwrapSecret(envelope, PASSPHRASE), OLD);
    assert.equal(envelope.fp, fingerprint(OLD));
    assert.ok(!JSON.stringify(envelope).includes(OLD), 'the secret is not in the envelope in the clear');

    assert.throws(() => unwrapSecret(envelope, 'a different passphrase!'), /Wrong recovery passphrase/);
    assert.throws(() => unwrapSecret({ ...envelope, data: Buffer.from('tampered with').toString('base64') }, PASSPHRASE), /Wrong recovery passphrase/);
    assert.throws(() => unwrapSecret({ ...envelope, fp: '0000000000000000' }, PASSPHRASE), /Wrong recovery passphrase/);
    assert.throws(() => unwrapSecret({ ...envelope, N: 1 << 30 }, PASSPHRASE), /won't accept/);
    assert.throws(() => unwrapSecret({ v: 9 }, PASSPHRASE), /no recovery envelope/);
    assert.notEqual(wrapSecret(OLD, PASSPHRASE).data, envelope.data, 'a fresh salt and iv every time');
});

test('the passphrase must be 12 to 200 characters and not blank', () => {
    assert.match(checkPassphrase('short'), /at least 12/);
    assert.match(checkPassphrase('x'.repeat(201)), /200 characters or fewer/);
    assert.match(checkPassphrase(' '.repeat(14)), /spaces/);
    assert.equal(checkPassphrase(PASSPHRASE), null);
    assert.match(checkPassphrase(undefined), /at least 12/);
});

test('setting the passphrase through the admin API validates it and reports the status', async () => {
    const call = async (body) => {
        const res = fakeRes();
        await adminController.setRecoveryPassphrase({ body, session: { userId: String(new mongoose.Types.ObjectId()), email: 'admin@example.test' } }, res);
        return res;
    };
    assert.equal((await call({ passphrase: PASSPHRASE, confirm: 'different passphrase' })).statusCode, 400);
    assert.equal((await call({ passphrase: 'short', confirm: 'short' })).statusCode, 400);
    assert.equal((await call({ confirm: 'x' })).statusCode, 400);
    assert.equal((await backupService.recoveryStatus()).configured, false);

    const ok = await call({ passphrase: PASSPHRASE, confirm: PASSPHRASE });
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.body.configured, true);
    assert.equal(ok.body.current, true);
    assert.ok(!JSON.stringify(ok.body).includes(PASSPHRASE));

    process.env.sessionSecret = NEW;
    assert.equal((await backupService.recoveryStatus()).current, false);
});

test('site backups carry the envelope once a passphrase is set, and only while it matches the secret', async () => {
    const first = await backupService.runBackup({ scope: 'site' }, { trigger: 'manual' });
    assert.equal(first.status, 'success');
    assert.equal(readBackup(first.file).meta.recovery, null);

    await backupService.setRecoveryPassphrase(PASSPHRASE, null);
    await wait(5);
    const second = await backupService.runBackup({ scope: 'site' }, { trigger: 'manual' });
    assert.equal(unwrapSecret(readBackup(second.file).meta.recovery, PASSPHRASE), OLD);

    process.env.sessionSecret = NEW;   // the passphrase was set for another secret: leave the stale envelope out
    await wait(5);
    const third = await backupService.runBackup({ scope: 'site' }, { trigger: 'manual' });
    assert.equal(readBackup(third.file).meta.recovery, null);
});

test('a personal backup never carries the envelope', async () => {
    await backupService.setRecoveryPassphrase(PASSPHRASE, null);
    const userId = String(new mongoose.Types.ObjectId());
    await wait(5);
    const run = await backupService.runBackup({ scope: 'user', userId }, { trigger: 'manual' });
    assert.equal(readBackup(run.file).meta.recovery, null);
});

test('recover() writes the secret, keeps what it replaces, and leaves things alone on a wrong passphrase', async () => {
    await backupService.setRecoveryPassphrase(PASSPHRASE, null);
    const run = await backupService.runBackup({ scope: 'site' }, { trigger: 'manual' });
    const file = path.join(scratch, 'backups', run.file);
    const secretsDir = path.join(scratch, 'secrets');
    fs.mkdirSync(secretsDir, { recursive: true });
    fs.writeFileSync(path.join(secretsDir, 'session-secret'), NEW);

    assert.throws(() => recover({ file, passphrase: 'not the passphrase!', secretsDir }), /Wrong recovery passphrase/);
    assert.equal(fs.readFileSync(path.join(secretsDir, 'session-secret'), 'utf8'), NEW);

    const result = recover({ file, passphrase: PASSPHRASE, secretsDir });
    assert.equal(fs.readFileSync(path.join(secretsDir, 'session-secret'), 'utf8'), OLD);
    assert.equal(fs.readFileSync(result.replaced, 'utf8'), NEW);

    assert.equal(recover({ file, passphrase: PASSPHRASE, secretsDir }).unchanged, true);

    const bare = path.join(scratch, 'bare.json.gz');
    fs.writeFileSync(bare, zlib.gzipSync(JSON.stringify({ meta: { scope: 'site' }, collections: {} })));
    assert.throws(() => recover({ file: bare, passphrase: PASSPHRASE, secretsDir }), /no recovery envelope/);
});

test('the command line works end to end with the passphrase in the environment', async () => {
    await backupService.setRecoveryPassphrase(PASSPHRASE, null);
    const run = await backupService.runBackup({ scope: 'site' }, { trigger: 'manual' });
    const secretsDir = path.join(scratch, 'cli-secrets');
    const script = path.join(__dirname, '..', 'scripts', 'recoverSecret.js');

    const wrong = spawnSync(process.execPath, [script, path.join(scratch, 'backups', run.file), '--secrets-dir', secretsDir, '--yes'], { env: { ...process.env, RECOVERY_PASSPHRASE: 'definitely wrong one' }, encoding: 'utf8' });
    assert.notEqual(wrong.status, 0);
    assert.match(wrong.stderr, /Wrong recovery passphrase/);
    assert.equal(fs.existsSync(path.join(secretsDir, 'session-secret')), false);

    const right = spawnSync(process.execPath, [script, path.join(scratch, 'backups', run.file), '--secrets-dir', secretsDir, '--yes'], { env: { ...process.env, RECOVERY_PASSPHRASE: PASSPHRASE }, encoding: 'utf8' });
    assert.equal(right.status, 0, right.stderr);
    assert.equal(fs.readFileSync(path.join(secretsDir, 'session-secret'), 'utf8'), OLD);
});

test('disaster recovery: a new machine refuses the backup, recovers the secret from it, then restores and reads everything', async () => {
    // The lost machine: a person with an encrypted payee, a recovery passphrase, and a backup.
    const id = new mongoose.Types.ObjectId();
    const salt = ownerKeys.newSalt();
    ownerKeys.forget(id);
    ownerKeys.register(id, salt);
    const { iv, ciphertext } = encrypt('Corner Grocery', id);
    await User.collection.insertOne({ _id: id, email: 'old@example.test', displayName: 'Old', keySalt: salt });
    await Payee.collection.insertOne({ _id: new mongoose.Types.ObjectId(), owner: id, nameIv: iv, nameCiphertext: ciphertext, nameHash: 'x' });
    await backupService.setRecoveryPassphrase(PASSPHRASE, null);
    const run = await backupService.runBackup({ scope: 'site' }, { trigger: 'manual' });
    const buffer = fs.readFileSync(path.join(scratch, 'backups', run.file));

    // The machine is gone. The new one has an empty database and its own, different secret.
    await db.reset();
    ownerKeys.forget(id);
    process.env.sessionSecret = NEW;
    const refused = await backupService.restoreFromBuffer({ scope: 'site' }, buffer, { trigger: 'manual' });
    assert.equal(refused.status, 'error');
    assert.match(refused.error, /recovery envelope/);
    assert.match(refused.error, /recovery passphrase/);
    assert.equal(await Payee.collection.countDocuments({}), 0);

    // Recover the secret from the backup file with the passphrase, then "restart" with it in place.
    const secretsDir = path.join(scratch, 'new-machine-secrets');
    const file = path.join(scratch, 'uploaded.json.gz');
    fs.writeFileSync(file, buffer);
    recover({ file, passphrase: PASSPHRASE, secretsDir });
    process.env.sessionSecret = fs.readFileSync(path.join(secretsDir, 'session-secret'), 'utf8');
    ownerKeys.forget(id);

    const restored = await backupService.restoreFromBuffer({ scope: 'site' }, buffer, { trigger: 'manual' });
    assert.equal(restored.status, 'success');
    const payee = await Payee.collection.findOne({});
    assert.equal(decrypt({ iv: payee.nameIv, ciphertext: payee.nameCiphertext }, payee.owner), 'Corner Grocery');
});
