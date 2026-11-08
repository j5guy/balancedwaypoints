const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const mongoose = require('mongoose');

global.appRoot = global.appRoot || path.join(__dirname, '..');
process.env.sessionSecret = 'secret-of-the-new-server';

const User = require('../models/user');
const Payee = require('../models/payee');
const ownerKeys = require('../utils/ownerKeys');
const { encrypt, decrypt } = require('../utils/secretCrypto');
const { wrapSecret } = require('../services/backup/recoveryEnvelope');
const recoveryRestore = require('../services/backup/recoveryRestore');
const db = require('./dbHelpers');

// A new machine restoring a backup from the browser: the recovery passphrase opens the envelope inside the file,
// the old server's session secret is saved and put to use without a restart, and the data then reads. Every failure
// leaves the secret, its file and the data exactly as they were.

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);

const EJSON = mongoose.mongo.BSON.EJSON;
const OLD = 'secret-of-the-old-server';
const NEW = 'secret-of-the-new-server';
const PASSPHRASE = 'correct horse battery staple';

let dir;
beforeEach(async () => {
    await db.reset();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-secrets-'));
    process.env.SECRETS_DIR = dir;
    process.env.sessionSecret = NEW;
    fs.writeFileSync(path.join(dir, 'session-secret'), NEW);
});
after(() => { delete process.env.SECRETS_DIR; });

const secretOnDisk = () => fs.readFileSync(path.join(dir, 'session-secret'), 'utf8');

// A site backup made by the old server: one person and one payee whose name is encrypted under that person's key,
// carrying a recovery envelope for `envelopeSecret`.
function oldServerBackup({ envelopeSecret = OLD, encryptedWith = OLD } = {}) {
    const keep = process.env.sessionSecret;
    process.env.sessionSecret = encryptedWith;
    const id = new mongoose.Types.ObjectId();
    const salt = ownerKeys.newSalt();
    ownerKeys.forget(id);
    ownerKeys.register(id, salt);
    const { iv, ciphertext } = encrypt('Corner Grocery', id);
    ownerKeys.forget(id);
    process.env.sessionSecret = keep;
    const file = zlib.gzipSync(JSON.stringify({
        meta: { app: 'balancedwaypoints', scope: 'site', userId: null, dumpedAt: new Date().toISOString(), recovery: wrapSecret(envelopeSecret, PASSPHRASE) },
        collections: {
            [User.collection.name]: EJSON.serialize([{ _id: id, email: 'old@example.test', displayName: 'Old', keySalt: salt }]),
            [Payee.collection.name]: EJSON.serialize([{ _id: new mongoose.Types.ObjectId(), owner: id, nameIv: iv, nameCiphertext: ciphertext, nameHash: 'x' }])
        }
    }));
    return { id, file };
}

test('a fresh install is told apart from one with people in it', async () => {
    assert.equal(await recoveryRestore.isFreshInstall(), true);
    await User.collection.insertOne({ _id: new mongoose.Types.ObjectId(), email: 'someone@example.test', displayName: 'Someone' });
    assert.equal(await recoveryRestore.isFreshInstall(), false);
});

test('the passphrase brings back the old secret, saves it and the restored data reads, with no restart', async () => {
    const { id, file } = oldServerBackup();

    const result = await recoveryRestore.restoreSite(file, { passphrase: PASSPHRASE });

    assert.equal(result.status, 'success');
    assert.equal(result.secretRestored, true);
    assert.equal(process.env.sessionSecret, OLD);
    assert.equal(secretOnDisk(), OLD);
    assert.ok(fs.readdirSync(dir).some((f) => f.startsWith('session-secret.replaced-')), 'the replaced secret is kept');
    assert.equal(ownerKeys.has(id), true);
    const payee = await Payee.collection.findOne({});
    assert.equal(decrypt({ iv: payee.nameIv, ciphertext: payee.nameCiphertext }, payee.owner), 'Corner Grocery');
    assert.equal(await recoveryRestore.isFreshInstall(), false);
});

test('a wrong passphrase changes nothing', async () => {
    const { file } = oldServerBackup();

    const result = await recoveryRestore.restoreSite(file, { passphrase: 'not the passphrase at all' });

    assert.equal(result.status, 'error');
    assert.equal(result.wrongPassphrase, true);
    assert.equal(process.env.sessionSecret, NEW);
    assert.equal(secretOnDisk(), NEW);
    assert.equal(await User.collection.countDocuments({}), 0);
});

test('with no passphrase the backup is refused and the page is told to ask for one', async () => {
    const { file } = oldServerBackup();

    const result = await recoveryRestore.restoreSite(file, {});

    assert.equal(result.status, 'error');
    assert.equal(result.needsPassphrase, true);
    assert.equal(process.env.sessionSecret, NEW);
    assert.equal(await User.collection.countDocuments({}), 0);
});

test('a restore that fails after the secret was swapped puts the secret and its file back', async () => {
    // The envelope holds OLD, but the data was written under a third secret, so it still can't be read.
    const { file } = oldServerBackup({ envelopeSecret: OLD, encryptedWith: 'some-third-secret' });

    const result = await recoveryRestore.restoreSite(file, { passphrase: PASSPHRASE });

    assert.equal(result.status, 'error');
    assert.equal(process.env.sessionSecret, NEW);
    assert.equal(secretOnDisk(), NEW);
    assert.equal(await User.collection.countDocuments({}), 0);
});

test('a secret that comes from the environment can\'t be changed here, and nothing is touched', async () => {
    fs.rmSync(path.join(dir, 'session-secret'));
    const { file } = oldServerBackup();

    const result = await recoveryRestore.restoreSite(file, { passphrase: PASSPHRASE });

    assert.equal(result.status, 'error');
    assert.match(result.error, /sessionSecret environment variable/);
    assert.equal(process.env.sessionSecret, NEW);
    assert.equal(fs.existsSync(path.join(dir, 'session-secret')), false);
    assert.equal(await User.collection.countDocuments({}), 0);
});

test('a backup made with the secret already in use restores without touching the secret', async () => {
    const { file } = oldServerBackup({ envelopeSecret: NEW, encryptedWith: NEW });

    const result = await recoveryRestore.restoreSite(file, { passphrase: PASSPHRASE });

    assert.equal(result.status, 'success');
    assert.equal(result.secretRestored, false);
    assert.equal(secretOnDisk(), NEW);
    assert.deepEqual(fs.readdirSync(dir), ['session-secret']);
});

// The first-run endpoints (controllers/setupRestoreController.js) are open only while nobody has signed up.
function fakeRes() {
    return { code: 200, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
}

test('the first-run restore endpoints work on an empty install and close once a person exists', async () => {
    const setup = require('../controllers/setupRestoreController');
    const { file } = oldServerBackup();

    const ok = fakeRes();
    await setup.restoreUpload({ file: { buffer: file }, body: { passphrase: PASSPHRASE } }, ok);
    assert.equal(ok.code, 200);
    assert.equal(ok.body.secretRestored, true);

    const later = fakeRes();
    await setup.restoreUpload({ file: { buffer: file }, body: { passphrase: PASSPHRASE } }, later);
    assert.equal(later.code, 403);
    const files = fakeRes();
    await setup.listFiles({}, files);
    assert.equal(files.code, 403);
});

test('a wrong passphrase on the first-run endpoint answers 422 and keeps the install open', async () => {
    const setup = require('../controllers/setupRestoreController');
    const { file } = oldServerBackup();

    const res = fakeRes();
    await setup.restoreUpload({ file: { buffer: file }, body: { passphrase: 'definitely the wrong one' } }, res);

    assert.equal(res.code, 422);
    assert.equal(res.body.wrongPassphrase, true);
    assert.equal(await recoveryRestore.isFreshInstall(), true);
});
