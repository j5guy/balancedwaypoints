const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const zlib = require('zlib');
const mongoose = require('mongoose');

process.env.sessionSecret = process.env.sessionSecret || 'test-session-secret';
global.appRoot = global.appRoot || path.join(__dirname, '..');

// syncService destructures fetchAccounts when it loads, so the fake goes in first.
const client = require('../services/simplefin/simplefinClient');
const bank = { accounts: [] };
client.fetchAccounts = async () => ({ accounts: bank.accounts, errors: [] });

const Account = require('../models/account');
const Category = require('../models/category');
const Project = require('../models/project');
const Rule = require('../models/rule');
const Transaction = require('../models/transaction');
const SimplefinConnection = require('../models/simplefinConnection');
const controller = require('../controllers/rulesController');
const { syncConnection } = require('../services/simplefin/syncService');
const backupService = require('../services/backup/backupService');
const { encrypt } = require('../utils/secretCrypto');
const { fakeRes } = require('./helpers');
const db = require('./dbHelpers');

// A rule's category and project are plain strings in the database. They must be the owner's own wherever they come in
// (the API, a restore) and bank sync must not trust them: another household's category id used to land on the
// transaction, and text that was not an id made every matching row fail on every sync.

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(() => {
    bank.accounts = [{ id: 'X', name: 'Bank', balance: '100.00', 'balance-date': 1760000000, transactions: [
        { id: 't1', posted: 1759000000, amount: '-5.00', payee: 'Coffee' }
    ] }];
    return db.reset();
});

const group = () => new mongoose.Types.ObjectId();

async function world() {
    const owner = db.newOwner();
    const stranger = db.newOwner();
    const mine = await Category.create({ owner, name: 'Food', group: group() });
    const theirs = await Category.create({ owner: stranger, name: 'Secret', group: group() });
    const myProject = await Project.create({ owner, name: 'Mine' });
    const theirProject = await Project.create({ owner: stranger, name: 'Theirs' });
    return { owner, stranger, mine, theirs, myProject, theirProject };
}

const rule = (actions) => ({ name: 'R', conditions: [{ field: 'payee', operator: 'contains', value: 'Coffee' }], actions });
const call = async (fn, owner, { params = {}, body = {} } = {}) => {
    const res = fakeRes();
    await fn({ params, body, query: {}, session: { userId: owner } }, res);
    return res;
};

test('a rule can set the owner\'s own category', async () => {
    const { owner, mine } = await world();
    const res = await call(controller.create, owner, { body: rule([{ type: 'setCategory', value: String(mine._id) }]) });
    assert.equal(res.statusCode, 201, JSON.stringify(res.body));
});

test('a rule with another household\'s category, or text that is not an id, is refused on create and update', async () => {
    const { owner, theirs, mine } = await world();
    for (const value of [String(theirs._id), 'Groceries', '']) {
        const res = await call(controller.create, owner, { body: rule([{ type: 'setCategory', value }]) });
        assert.equal(res.statusCode, 400, JSON.stringify(value));
        assert.match(res.body.error, /category/i);
    }
    assert.equal(await Rule.countDocuments({}), 0);

    const ok = await call(controller.create, owner, { body: rule([{ type: 'setCategory', value: String(mine._id) }]) });
    const changed = await call(controller.update, owner, { params: { id: String(ok.body.id) }, body: { actions: [{ type: 'setCategory', value: String(theirs._id) }] } });
    assert.equal(changed.statusCode, 400);
    assert.equal((await Rule.findById(ok.body.id)).actions[0].value, String(mine._id));
});

async function syncWithRule(owner, actions) {
    const { iv, ciphertext } = encrypt('https://user:pass@bridge.example.com/simplefin', owner);
    const connection = await SimplefinConnection.create({ owner, accessUrlIv: iv, accessUrlCiphertext: ciphertext });
    await Account.create({ owner, name: 'Checking', simplefinConnection: connection._id, simplefinAccountId: 'X' });
    // Written around the controller, the way an older version, a restore or a hand-edited file could have stored it.
    await Rule.collection.insertOne({ owner, name: 'R', priority: 0, stopProcessing: false, active: true, conditions: rule(actions).conditions, actions });
    return syncConnection(connection);
}

test('bank sync does not write another household\'s category or project, and still imports the row', async () => {
    const { owner, theirs, theirProject } = await world();

    const result = await syncWithRule(owner, [{ type: 'setCategory', value: String(theirs._id) }, { type: 'setProject', value: String(theirProject._id) }]);

    assert.equal(result.created, 1, JSON.stringify(result));
    const [txn] = await Transaction.find({ owner }).lean();
    assert.equal(txn.category, null);
    assert.equal(txn.project, null);
});

test('bank sync imports a row whose rule holds text instead of an id, uncategorized', async () => {
    const { owner } = await world();

    const result = await syncWithRule(owner, [{ type: 'setCategory', value: 'Groceries' }]);

    assert.equal(result.created, 1, JSON.stringify(result));
    assert.deepEqual(result.warnings, []);
    assert.equal((await Transaction.findOne({ owner }).lean()).category, null);
});

test('bank sync still applies the owner\'s own category and project', async () => {
    const { owner, mine, myProject } = await world();

    await syncWithRule(owner, [{ type: 'setCategory', value: String(mine._id) }, { type: 'setProject', value: String(myProject._id) }]);

    const txn = await Transaction.findOne({ owner }).lean();
    assert.equal(String(txn.category), String(mine._id));
    assert.equal(String(txn.project), String(myProject._id));
});

// --- personal restore ---

const EJSON = mongoose.mongo.BSON.EJSON;
const userFile = (userId, collections) => zlib.gzipSync(JSON.stringify({
    meta: { app: 'balancedwaypoints', scope: 'user', userId: String(userId), dumpedAt: new Date().toISOString() },
    collections: Object.fromEntries(Object.entries(collections).map(([name, docs]) => [name, EJSON.serialize(docs)]))
}));
const restore = (userId, buffer) => backupService.restoreFromBuffer({ scope: 'user', userId: String(userId) }, buffer, { trigger: 'manual', triggeredBy: userId });
const ruleDoc = (owner, actions) => ({ _id: new mongoose.Types.ObjectId(), owner, name: 'Planted', priority: 0, stopProcessing: false, active: true, conditions: [], actions });

test('a personal restore with a rule pointing at another owner\'s category or project is refused and nothing changes', async () => {
    const { owner, theirs, theirProject, mine } = await world();
    const existing = ruleDoc(owner, [{ type: 'setCategory', value: String(mine._id) }]);
    await Rule.collection.insertOne(existing);

    for (const action of [{ type: 'setCategory', value: String(theirs._id) }, { type: 'setProject', value: String(theirProject._id) }]) {
        const result = await restore(owner, userFile(owner, { [Rule.collection.name]: [ruleDoc(owner, [action])] }));
        assert.equal(result.status, 'error', action.type);
        assert.match(result.error, /another account/);
    }
    assert.deepEqual((await Rule.collection.find({ owner }).toArray()).map((d) => String(d._id)), [String(existing._id)]);
});

test('a personal restore with rules that point at the owner\'s own records, or hold no id, goes through', async () => {
    const { owner, mine, myProject } = await world();

    const result = await restore(owner, userFile(owner, { [Rule.collection.name]: [
        ruleDoc(owner, [{ type: 'setCategory', value: String(mine._id) }, { type: 'setProject', value: String(myProject._id) }]),
        ruleDoc(owner, [{ type: 'setCategory', value: 'Groceries' }, { type: 'renamePayee', value: 'Shop' }])
    ] }));

    assert.equal(result.status, 'success', JSON.stringify(result));
    assert.equal(await Rule.countDocuments({ owner }), 2);
});
