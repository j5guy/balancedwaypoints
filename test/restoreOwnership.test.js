const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const zlib = require('zlib');
const mongoose = require('mongoose');

global.appRoot = global.appRoot || path.join(__dirname, '..');

const Account = require('../models/account');
const Transaction = require('../models/transaction');
const backupService = require('../services/backup/backupService');
const db = require('./dbHelpers');

// A personal restore trusts nothing in the file: every document must belong to the person restoring, nothing may point
// at someone else's records, and a restore that fails part-way puts the earlier data back.

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(db.reset);

const EJSON = mongoose.mongo.BSON.EJSON;
const oid = () => new mongoose.Types.ObjectId();

// A hand-made personal backup, the way anyone could write one.
const userFile = (userId, collections, metaUserId = userId) => zlib.gzipSync(JSON.stringify({
    meta: { app: 'balancedwaypoints', scope: 'user', userId: String(metaUserId), dumpedAt: new Date().toISOString() },
    collections: Object.fromEntries(Object.entries(collections).map(([name, docs]) => [name, EJSON.serialize(docs)]))
}));

const restore = (userId, buffer) => backupService.restoreFromBuffer({ scope: 'user', userId: String(userId) }, buffer, { trigger: 'manual', triggeredBy: userId });

const account = (owner, extra = {}) => ({ _id: oid(), owner, name: 'Checking', type: 'checking', ...extra });
const txn = (owner, acct, extra = {}) => ({ _id: oid(), owner, account: acct, amountCents: -500, date: new Date('2026-01-05'), ...extra });
const names = async (model, owner) => (await model.collection.find({ owner }).toArray()).map((d) => String(d._id)).sort();

test('a file with a document owned by someone else is refused and nothing changes', async () => {
    const me = db.newOwner();
    const other = db.newOwner();
    const mine = account(me);
    const theirs = account(other);
    await Account.collection.insertMany([mine, theirs]);

    const planted = account(other, { name: 'Planted' });
    const result = await restore(me, userFile(me, { [Account.collection.name]: [account(me, { name: 'New' }), planted] }));

    assert.equal(result.status, 'error');
    assert.match(result.error, /another account/);
    assert.deepEqual(await names(Account, me), [String(mine._id)]);
    assert.deepEqual(await names(Account, other), [String(theirs._id)]);
});

test('a document with no owner, or an owner written as text, is refused', async () => {
    const me = db.newOwner();
    const kept = account(me);
    await Account.collection.insertOne(kept);

    for (const bad of [{ _id: oid(), name: 'No owner', type: 'checking' }, { ...account(me), owner: String(me) }]) {
        const result = await restore(me, userFile(me, { [Account.collection.name]: [bad] }));
        assert.equal(result.status, 'error');
    }
    assert.deepEqual(await names(Account, me), [String(kept._id)]);
});

test('a document that reuses an id belonging to someone else is refused', async () => {
    const me = db.newOwner();
    const other = db.newOwner();
    const theirs = account(other, { name: 'Theirs' });
    await Account.collection.insertOne(theirs);

    const result = await restore(me, userFile(me, { [Account.collection.name]: [{ ...account(me), _id: theirs._id }] }));

    assert.equal(result.status, 'error');
    const row = await Account.collection.findOne({ _id: theirs._id });
    assert.equal(String(row.owner), String(other));
    assert.equal(row.name, 'Theirs');
});

test('the same id twice in one file is refused', async () => {
    const me = db.newOwner();
    const a = account(me);
    const result = await restore(me, userFile(me, { [Account.collection.name]: [a, a] }));
    assert.equal(result.status, 'error');
});

test('a transaction pointing at another person\'s account is refused', async () => {
    const me = db.newOwner();
    const other = db.newOwner();
    const theirs = account(other);
    const mine = account(me);
    await Account.collection.insertMany([theirs, mine]);

    const result = await restore(me, userFile(me, {
        [Account.collection.name]: [mine],
        [Transaction.collection.name]: [txn(me, theirs._id)]
    }));

    assert.equal(result.status, 'error');
    assert.match(result.error, /another account/);
    assert.equal(await Transaction.collection.countDocuments({}), 0);
});

test('an account linked to someone else\'s bank connection is refused', async () => {
    const me = db.newOwner();
    const other = db.newOwner();
    const SimplefinConnection = require('../models/simplefinConnection');
    const connection = { _id: oid(), owner: other };
    await SimplefinConnection.collection.insertOne(connection);

    const result = await restore(me, userFile(me, { [Account.collection.name]: [account(me, { simplefinConnection: connection._id, simplefinAccountId: 'ACT-1' })] }));

    assert.equal(result.status, 'error');
    assert.equal(await Account.collection.countDocuments({ owner: me }), 0);
});

test('a genuine backup of your own data restores, including links between its records', async () => {
    const me = db.newOwner();
    const other = db.newOwner();
    const otherRow = account(other, { name: 'Other person' });
    const oldRow = account(me, { name: 'Old' });
    await Account.collection.insertMany([otherRow, oldRow]);

    const a = account(me, { name: 'Restored' });
    const t = txn(me, a._id);
    const result = await restore(me, userFile(me, { [Account.collection.name]: [a], [Transaction.collection.name]: [t] }));

    assert.equal(result.status, 'success');
    assert.deepEqual(await names(Account, me), [String(a._id)]);
    assert.deepEqual(await names(Transaction, me), [String(t._id)]);
    assert.deepEqual(await names(Account, other), [String(otherRow._id)]);
});

test('a file made for another user is still refused', async () => {
    const me = db.newOwner();
    const other = db.newOwner();
    const result = await restore(me, userFile(other, { [Account.collection.name]: [account(other)] }));
    assert.equal(result.status, 'error');
    assert.match(result.error, /does not belong to your account/);
});

test('a restore that fails part-way leaves the existing data as it was', async () => {
    const me = db.newOwner();
    const other = db.newOwner();
    const oldAccount = account(me, { name: 'Old account' });
    const oldTxn = txn(me, oldAccount._id, { syncKey: 'bank-1' });
    const otherAccount = account(other);
    await Account.collection.insertMany([oldAccount, otherAccount]);
    await Transaction.collection.insertOne(oldTxn);

    // Two rows with the same sync key break the unique index, after the accounts were already replaced.
    const a = account(me, { name: 'From the file' });
    const result = await restore(me, userFile(me, {
        [Account.collection.name]: [a],
        [Transaction.collection.name]: [txn(me, a._id, { syncKey: 'dup' }), txn(me, a._id, { syncKey: 'dup' })]
    }));

    assert.equal(result.status, 'error');
    assert.match(result.error, /Nothing was changed/);
    assert.deepEqual(await names(Account, me), [String(oldAccount._id)]);
    assert.deepEqual(await names(Transaction, me), [String(oldTxn._id)]);
    assert.deepEqual(await names(Account, other), [String(otherAccount._id)]);
});

test('a file that is not readable changes nothing', async () => {
    const me = db.newOwner();
    const kept = account(me);
    await Account.collection.insertOne(kept);
    const broken = zlib.gzipSync(JSON.stringify({
        meta: { scope: 'user', userId: String(me) },
        collections: { [Account.collection.name]: [{ _id: { $oid: 'not-an-id' }, owner: { $oid: String(me) } }] }
    }));
    const result = await restore(me, broken);
    assert.equal(result.status, 'error');
    assert.deepEqual(await names(Account, me), [String(kept._id)]);
});
