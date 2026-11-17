const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

process.env.sessionSecret = process.env.sessionSecret || 'test-session-secret';
global.appRoot = global.appRoot || path.join(__dirname, '..');

// syncService destructures fetchAccounts when it loads, so the fake goes in first.
const client = require('../services/simplefin/simplefinClient');
const bank = { accounts: [] };
client.fetchAccounts = async () => ({ accounts: bank.accounts, errors: [] });

const Account = require('../models/account');
const Rule = require('../models/rule');
const Tag = require('../models/tag');
const Transaction = require('../models/transaction');
const SimplefinConnection = require('../models/simplefinConnection');
const tagsDb = require('../services/database/tags');
const controller = require('../controllers/rulesController');
const { applyRules, applyRulesResolved } = require('../services/rules/applyRules');
const { syncConnection } = require('../services/simplefin/syncService');
const { encrypt } = require('../utils/secretCrypto');
const { fakeRes } = require('./helpers');
const db = require('./dbHelpers');

// A rule's "Add tag" names the tag by its text. A value the Tags page would refuse (over 40 characters) could be saved and then
// failed to create the tag at every match, which in the bank syncs cost the whole transaction for good; renaming or deleting a
// tag left the rule behind, so the old tag came back at the next sync.

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(() => {
    bank.accounts = [{ id: 'X', name: 'Bank', balance: '100.00', 'balance-date': 1760000000, transactions: [
        { id: 't1', posted: 1759000000, amount: '-5.00', payee: 'Coffee' }
    ] }];
    return db.reset();
});

const rule = (...actions) => ({ name: 'R', conditions: [{ field: 'payee', operator: 'contains', value: 'Coffee' }], actions });
const call = async (fn, owner, { params = {}, body = {} } = {}) => {
    const res = fakeRes();
    await fn({ params, body, query: {}, session: { userId: owner } }, res);
    return res;
};
const storedRule = (owner, ...actions) => Rule.collection.insertOne({ owner, name: 'R', priority: 0, stopProcessing: false, active: true, conditions: rule().conditions, actions });
const ruleActions = async (owner) => (await Rule.findOne({ owner }).lean()).actions.map((a) => [a.type, a.value]);

async function linkedAccount(owner) {
    const { iv, ciphertext } = encrypt('https://user:pass@bridge.example.com/simplefin', owner);
    const connection = await SimplefinConnection.create({ owner, accessUrlIv: iv, accessUrlCiphertext: ciphertext });
    await Account.create({ owner, name: 'Checking', simplefinConnection: connection._id, simplefinAccountId: 'X' });
    return connection;
}

// --- saving a rule ---

test('an add-tag value of 40 characters or fewer is accepted', async () => {
    const owner = db.newOwner();
    for (const value of ['biz', 'x'.repeat(40)]) {
        const res = await call(controller.create, owner, { body: rule({ type: 'addTag', value }) });
        assert.equal(res.statusCode, 201, `${value.length}: ${JSON.stringify(res.body)}`);
    }
});

test('a 200-character, a 41-character or a blank add-tag value is a 400 on create and update', async () => {
    const owner = db.newOwner();
    for (const value of ['x'.repeat(200), 'x'.repeat(41), '', '   ']) {
        const res = await call(controller.create, owner, { body: rule({ type: 'addTag', value }) });
        assert.equal(res.statusCode, 400, JSON.stringify(value.length));
        assert.match(res.body.error, /tag/i);
    }
    assert.equal(await Rule.countDocuments({}), 0);

    const ok = await call(controller.create, owner, { body: rule({ type: 'addTag', value: 'biz' }) });
    const changed = await call(controller.update, owner, { params: { id: String(ok.body.id) }, body: { actions: [{ type: 'addTag', value: 'x'.repeat(200) }] } });
    assert.equal(changed.statusCode, 400);
    assert.deepEqual(await ruleActions(owner), [['addTag', 'biz']]);
});

// --- renaming and deleting a tag ---

test('renaming a tag renames it in the rules that add it', async () => {
    const owner = db.newOwner();
    const tag = await Tag.create({ owner, name: 'Biz' });
    await storedRule(owner, { type: 'addTag', value: 'Biz' }, { type: 'addTag', value: 'Other' });

    await tagsDb.update(tag._id, { name: 'Business' }, owner);

    assert.deepEqual(await ruleActions(owner), [['addTag', 'Business'], ['addTag', 'Other']]);
    const resolved = await applyRulesResolved(await Rule.find({ owner }), { payee: 'Coffee', amountCents: -500 }, owner);
    assert.deepEqual(resolved.tags.map((t) => t.name).sort(), ['Business', 'Other']);
    assert.equal(await Tag.countDocuments({ owner, name: 'Biz' }), 0, 'the old name did not come back');
});

test('renaming to a name that is already taken changes nothing', async () => {
    const owner = db.newOwner();
    const tag = await Tag.create({ owner, name: 'Biz' });
    await Tag.create({ owner, name: 'Taken' });
    await storedRule(owner, { type: 'addTag', value: 'Biz' });

    await assert.rejects(tagsDb.update(tag._id, { name: 'Taken' }, owner), (err) => err.code === 11000);

    assert.deepEqual(await ruleActions(owner), [['addTag', 'Biz']]);
});

test('deleting a tag removes the rule actions that add it, and a later sync does not bring it back', async () => {
    const owner = db.newOwner();
    const tag = await Tag.create({ owner, name: 'Biz' });
    await storedRule(owner, { type: 'addTag', value: 'Biz' }, { type: 'addTag', value: 'Keep' });
    const connection = await linkedAccount(owner);

    await tagsDb.remove(tag._id, owner);
    assert.deepEqual(await ruleActions(owner), [['addTag', 'Keep']]);

    const result = await syncConnection(connection);

    assert.equal(result.created, 1, JSON.stringify(result));
    assert.equal(await Tag.countDocuments({ owner, name: 'Biz' }), 0);
    const [txn] = await Transaction.find({ owner }).populate('tags').lean();
    assert.deepEqual(txn.tags.map((t) => t.name), ['Keep']);
});

test('another owner\'s rules are left alone', async () => {
    const owner = db.newOwner();
    const other = db.newOwner();
    const tag = await Tag.create({ owner, name: 'Biz' });
    await storedRule(other, { type: 'addTag', value: 'Biz' });

    await tagsDb.update(tag._id, { name: 'Business' }, owner);
    await tagsDb.remove(tag._id, owner);

    assert.deepEqual(await ruleActions(other), [['addTag', 'Biz']]);
});

// --- a rule that is already out of step must not cost a transaction ---

test('bank sync saves the row when a stored rule has an add-tag value that can never be a tag', async () => {
    const owner = db.newOwner();
    await storedRule(owner, { type: 'addTag', value: 'x'.repeat(300) }, { type: 'addTag', value: 'fine' });
    const connection = await linkedAccount(owner);

    const result = await syncConnection(connection);

    assert.equal(result.created, 1, JSON.stringify(result));
    assert.ok(result.warnings.some((w) => /too long/.test(w)), JSON.stringify(result.warnings));
    const [txn] = await Transaction.find({ owner }).populate('tags').lean();
    assert.deepEqual(txn.tags.map((t) => t.name), ['fine']);
    assert.equal(await Tag.countDocuments({ owner }), 1);
});

test('the row is found as already imported at the next sync, not failed again', async () => {
    const owner = db.newOwner();
    await storedRule(owner, { type: 'addTag', value: 'x'.repeat(300) });
    const connection = await linkedAccount(owner);

    await syncConnection(connection);
    const again = await syncConnection(connection);

    assert.equal(again.created, 0);
    assert.equal(await Transaction.countDocuments({ owner }), 1);
});

test('the rules engine drops tag names that can never be created, and reports them', async () => {
    const owner = db.newOwner();
    const rules = [{ conditions: rule().conditions, actions: [{ type: 'addTag', value: 'ok' }, { type: 'addTag', value: 'y'.repeat(151) }, { type: 'addTag', value: '  ' }] }];

    const names = await applyRules(rules, { payee: 'Coffee', amountCents: -500 });
    assert.deepEqual(names.tagNames, ['ok']);

    const resolved = await applyRulesResolved(rules, { payee: 'Coffee', amountCents: -500 }, owner);
    assert.deepEqual(resolved.tags.map((t) => t.name), ['ok']);
    assert.equal(resolved.problems.length, 2);
});
