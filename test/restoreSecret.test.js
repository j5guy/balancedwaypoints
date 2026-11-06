const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const zlib = require('zlib');
const mongoose = require('mongoose');

global.appRoot = global.appRoot || path.join(__dirname, '..');
process.env.sessionSecret = 'secret-of-the-old-server';

const User = require('../models/user');
const Payee = require('../models/payee');
const ownerKeys = require('../utils/ownerKeys');
const { encrypt, decrypt } = require('../utils/secretCrypto');
const { nothingReadable } = require('../services/backup/restoreReadable');
const backupService = require('../services/backup/backupService');
const db = require('./dbHelpers');

// A backup restored onto an install with a different session secret used to look fine (accounts, budgets and rules
// have nothing encrypted) while every register and payee list failed. It is now refused, and undone, with a message
// that says what to do; with the right secret the same file restores and reads.

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(db.reset);

const EJSON = mongoose.mongo.BSON.EJSON;
const OLD = 'secret-of-the-old-server';
const NEW = 'secret-of-the-new-server';

// A site backup made by the old server: one person and one payee whose name is encrypted under that person's key.
function oldServerBackup() {
    process.env.sessionSecret = OLD;
    const id = new mongoose.Types.ObjectId();
    const salt = ownerKeys.newSalt();
    ownerKeys.forget(id);
    ownerKeys.register(id, salt);
    const { iv, ciphertext } = encrypt('Corner Grocery', id);
    const file = zlib.gzipSync(JSON.stringify({
        meta: { app: 'balancedwaypoints', scope: 'site', userId: null, dumpedAt: new Date().toISOString() },
        collections: {
            [User.collection.name]: EJSON.serialize([{ _id: id, email: 'old@example.test', displayName: 'Old', keySalt: salt }]),
            [Payee.collection.name]: EJSON.serialize([{ _id: new mongoose.Types.ObjectId(), owner: id, nameIv: iv, nameCiphertext: ciphertext, nameHash: 'x' }])
        }
    }));
    ownerKeys.forget(id);
    return { id, file };
}

const restore = (file) => backupService.restoreFromBuffer({ scope: 'site' }, file, { trigger: 'manual' });

test('a backup from a server with another session secret is refused and the existing data is kept', async () => {
    const { id, file } = oldServerBackup();

    process.env.sessionSecret = NEW;
    const resident = new mongoose.Types.ObjectId();
    await User.collection.insertOne({ _id: resident, email: 'new@example.test', displayName: 'New' });

    const result = await restore(file);

    assert.equal(result.status, 'error');
    assert.match(result.error, /different session secret/);
    assert.match(result.error, /Nothing was changed/);
    assert.equal(await Payee.collection.countDocuments({}), 0);
    const users = await User.collection.find({}).toArray();
    assert.deepEqual(users.map((u) => String(u._id)), [String(resident)]);
    assert.equal(await User.collection.countDocuments({ _id: id }), 0);
});

test('the same backup restores, and reads, once the original secret is in place', async () => {
    const { id, file } = oldServerBackup();

    process.env.sessionSecret = NEW;
    assert.equal((await restore(file)).status, 'error');

    process.env.sessionSecret = OLD;
    ownerKeys.forget(id); // keys derived under the wrong secret are cached per person
    const result = await restore(file);

    assert.equal(result.status, 'success');
    const payee = await Payee.collection.findOne({});
    assert.equal(decrypt({ iv: payee.nameIv, ciphertext: payee.nameCiphertext }, payee.owner), 'Corner Grocery');
});

test('a site restore loads the restored people\'s keys straight away', async () => {
    const { id, file } = oldServerBackup();
    process.env.sessionSecret = OLD;
    assert.equal(ownerKeys.has(id), false);

    assert.equal((await restore(file)).status, 'success');

    assert.equal(ownerKeys.has(id), true);
});

test('a backup with nothing encrypted in it restores whatever the secret', async () => {
    process.env.sessionSecret = NEW;
    const id = new mongoose.Types.ObjectId();
    const file = zlib.gzipSync(JSON.stringify({
        meta: { app: 'balancedwaypoints', scope: 'site', userId: null, dumpedAt: new Date().toISOString() },
        collections: { [User.collection.name]: EJSON.serialize([{ _id: id, email: 'plain@example.test', displayName: 'Plain', keySalt: ownerKeys.newSalt() }]) }
    }));
    assert.equal((await restore(file)).status, 'success');
});

test('the readability check needs every sampled value to fail, and ignores documents with nothing encrypted', () => {
    process.env.sessionSecret = OLD;
    const owner = new mongoose.Types.ObjectId();
    ownerKeys.forget(owner);
    ownerKeys.register(owner, ownerKeys.newSalt());
    const good = encrypt('readable', owner);
    const goodDoc = { owner, nameIv: good.iv, nameCiphertext: good.ciphertext };
    const badDoc = { owner, nameIv: good.iv, nameCiphertext: Buffer.from('not the real ciphertext, not at all').toString('base64') };

    assert.equal(nothingReadable([{ name: 'payees', docs: [{ owner, name: 'plain' }] }]), false);
    assert.equal(nothingReadable([{ name: 'payees', docs: [badDoc, goodDoc] }]), false);
    assert.equal(nothingReadable([{ name: 'payees', docs: [badDoc, badDoc] }]), true);
    assert.equal(nothingReadable([]), false);
});
