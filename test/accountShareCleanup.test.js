const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

process.env.sessionSecret = process.env.sessionSecret || 'test-session-secret';

const Account = require('../models/account');
const AccountShare = require('../models/accountShare');
const Schedule = require('../models/schedule');
const Transaction = require('../models/transaction');
const User = require('../models/user');
const accountsDb = require('../services/database/accounts');
const shares = require('../services/database/accountShares');
const { repairOrphanedAccountShares } = require('../config/mongoose');
const db = require('./dbHelpers');

// A readwrite share on one account unlocks the owner's whole categorization system (categories, payees, rules, budget)
// for the person it is shared with. Deleting the only shared account must end that, and a share left behind by an older
// delete must not keep granting it.

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(db.reset);

const monthly = { kind: 'interval', unit: 'months', interval: 1 };

async function world() {
    const owner = db.newOwner();
    const partner = db.newOwner();
    await User.collection.insertMany([
        { _id: owner, email: 'owner@example.test', displayName: 'Owner' },
        { _id: partner, email: 'partner@example.test', displayName: 'Partner' }
    ]);
    const checking = await Account.create({ owner, name: 'Checking' });
    const savings = await Account.create({ owner, name: 'Savings' });
    const share = (account, permission = 'readwrite') => AccountShare.create({ account: account._id, owner, sharedWith: partner, permission });
    return { owner, partner, checking, savings, share };
}

async function noOwnerWideAccess(partner, owner) {
    assert.equal(!!(await shares.hasWriteAccessToOwner(partner, owner)), false, 'no write access to the owner\'s data');
    assert.deepEqual(await shares.listActingOwners(partner), [], 'the owner is not offered in "Managing"');
    assert.equal((await shares.listWritableAccountIds(partner, owner)).size, 0);
}

test('deleting the only shared account ends the share and the owner-wide access', async () => {
    const { owner, partner, checking, share } = await world();
    await share(checking);
    assert.equal(!!(await shares.hasWriteAccessToOwner(partner, owner)), true, 'sanity: the share works first');

    assert.ok(await accountsDb.remove(checking._id, owner));

    assert.equal(await AccountShare.countDocuments({ account: checking._id }), 0);
    await noOwnerWideAccess(partner, owner);
});

test('force-deleting the only shared account ends it too', async () => {
    const { owner, partner, checking, share } = await world();
    await share(checking);
    await Transaction.create({ owner, account: checking._id, date: new Date(), amountCents: -500, cleared: 'cleared' });
    await accountsDb.update(checking._id, { closed: true }, owner);

    assert.ok(await accountsDb.forceRemove(checking._id, owner));

    assert.equal(await AccountShare.countDocuments({}), 0);
    await noOwnerWideAccess(partner, owner);
});

test('a share on another account that still exists keeps working', async () => {
    const { owner, partner, checking, savings, share } = await world();
    await share(checking);
    await share(savings);

    await accountsDb.remove(checking._id, owner);

    assert.equal(!!(await shares.hasWriteAccessToOwner(partner, owner)), true);
    assert.deepEqual([...(await shares.listWritableAccountIds(partner, owner))], [String(savings._id)]);
    assert.equal((await shares.listActingOwners(partner)).length, 1);
});

test('a share row left behind by an older delete grants nothing, and startup removes it', async () => {
    const { owner, partner, checking, share } = await world();
    await share(checking);
    // The old behaviour: the account is gone, the share row stays.
    await Account.collection.deleteOne({ _id: checking._id });

    await noOwnerWideAccess(partner, owner);
    assert.deepEqual(await shares.listSharedWithMe(partner), []);
    assert.equal(await AccountShare.countDocuments({}), 1, 'still there until the cleanup runs');

    await repairOrphanedAccountShares();

    assert.equal(await AccountShare.countDocuments({}), 0);
});

test('the startup cleanup leaves shares of accounts that exist alone', async () => {
    const { checking, share } = await world();
    await share(checking);

    await repairOrphanedAccountShares();

    assert.equal(await AccountShare.countDocuments({}), 1);
});

test('a share row whose account belongs to someone else grants nothing', async () => {
    const { owner, partner, share } = await world();
    const strangers = db.newOwner();
    const foreign = await Account.create({ owner: strangers, name: 'Theirs' });
    await AccountShare.collection.insertOne({ account: foreign._id, owner, sharedWith: partner, permission: 'readwrite' });
    assert.ok(share);

    await noOwnerWideAccess(partner, owner);
});

test('schedules on the deleted account go; schedules elsewhere that transfer to it or autopay from it are switched off', async () => {
    const { owner, checking, savings } = await world();
    const card = await Account.create({ owner, name: 'Card' });
    const mk = (extra) => Schedule.create({ owner, name: 'S', amountCents: -1000, frequency: monthly, nextDate: new Date('2026-12-01T00:00:00.000Z'), autoEnter: true, ...extra });
    const onSavings = await mk({ account: savings._id });
    const transferIn = await mk({ account: checking._id, transferAccount: savings._id });
    const autopay = await mk({ account: card._id, autopay: true, autopayFromAccount: savings._id });
    const unrelated = await mk({ account: card._id });
    await accountsDb.update(savings._id, { closed: true }, owner);

    await accountsDb.forceRemove(savings._id, owner);

    assert.equal(await Schedule.countDocuments({ _id: onSavings._id }), 0);
    const t = await Schedule.findById(transferIn._id);
    assert.equal(t.transferAccount, null);
    assert.equal(t.active, false);
    assert.equal(t.autoEnter, false);
    const a = await Schedule.findById(autopay._id);
    assert.equal(a.autopayFromAccount, null);
    assert.equal(a.autopay, false);
    assert.equal(a.active, false);
    const u = await Schedule.findById(unrelated._id);
    assert.equal(u.active, true);
    assert.equal(u.autoEnter, true);
});

test('deleting an empty account also leaves no schedule pointing at it', async () => {
    const { owner, checking, savings } = await world();
    const transferIn = await Schedule.create({ owner, name: 'T', account: checking._id, transferAccount: savings._id, amountCents: -1000, frequency: monthly, nextDate: new Date('2026-12-01T00:00:00.000Z') });

    await accountsDb.remove(savings._id, owner);

    const t = await Schedule.findById(transferIn._id);
    assert.equal(t.transferAccount, null);
    assert.equal(t.active, false);
    assert.ok(mongoose.connection.readyState === 1);
});
