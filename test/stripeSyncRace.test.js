const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

process.env.sessionSecret = process.env.sessionSecret || 'test-session-secret';

// syncService destructures listBalanceTransactions when it loads, so the fake goes in first. It answers slowly so two
// runs that start together are both still waiting on Stripe when the other begins.
let stripeEntries = [];
require('../services/stripe/stripeClient').listBalanceTransactions = async () => {
    await new Promise((resolve) => setTimeout(resolve, 40));
    return stripeEntries;
};

const Transaction = require('../models/transaction');
const accountsDb = require('../services/database/accounts');
const connectionsDb = require('../services/database/stripeConnections');
const { syncConnection, reconcilePayouts } = require('../services/stripe/syncService');
const db = require('./dbHelpers');

// The Stripe sync has to survive overlapping runs (the Sync button during the boot or cron run, a double click, a second
// app server): each Stripe entry lands once and each payout gets exactly one bank deposit.

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(async () => {
    await db.reset();
    const now = Math.floor(Date.now() / 1000);
    stripeEntries = [
        { id: 'txn_charge', type: 'charge', reporting_category: 'charge', amount: 10000, fee: 320, currency: 'usd', created: now - 3600, description: 'Order 1' },
        { id: 'txn_refund', type: 'refund', reporting_category: 'refund', amount: -2000, fee: 0, currency: 'usd', created: now - 3000, description: 'Refund' },
        { id: 'txn_payout', type: 'payout', reporting_category: 'payout', amount: -7680, fee: 0, currency: 'usd', created: now - 1800, description: 'Weekly' }
    ];
});

const makeConnection = (owner, stripe, bank, extra = {}) => connectionsDb.create({
    owner, label: 'Stripe', key: 'rk_test_abcdefghijklmnop', account: stripe._id, payoutAccount: bank._id, bankDepositsImported: false, ...extra
});

async function setup(owner, extra = {}) {
    const stripe = await accountsDb.create({ owner, name: 'Stripe balance', type: 'other', onBudget: false, startingBalanceCents: 0 });
    const bank = await accountsDb.create({ owner, name: 'Bank', type: 'checking', onBudget: true, startingBalanceCents: 0 });
    return { stripe, bank, connection: await makeConnection(owner, stripe, bank, extra) };
}

const insertLeg = (owner, account, n) => Transaction.collection.insertOne({
    owner, account, date: new Date(), amountCents: -5000, cleared: 'cleared', importedId: `stripe:txn_p${n}:payout`,
    syncKey: `stripe:txn_p${n}:payout`, transferId: null, transferAccount: null
});

test('two syncs started together import each entry once and add a single deposit', async () => {
    const owner = db.newOwner();
    const { stripe, bank, connection } = await setup(owner);

    const [a, b] = await Promise.all([syncConnection(connection), syncConnection(connection)]);

    assert.equal(await Transaction.countDocuments({ account: stripe._id }), 4, 'charge, its fee, refund and payout');
    const deposits = await Transaction.find({ account: bank._id });
    assert.equal(deposits.length, 1);
    assert.equal(deposits[0].amountCents, 7680);
    const leg = await Transaction.findOne({ account: stripe._id, importedId: 'stripe:txn_payout:payout' });
    assert.equal(String(leg.transferId), String(deposits[0].transferId), 'the two sides share one transfer id');
    assert.equal(String(leg.transferAccount), String(bank._id));
    assert.equal(String(deposits[0].transferAccount), String(stripe._id));
    assert.deepEqual(a, b, 'the second caller shares the first run\'s result');
});

test('runs that do not share the in-process lock (a second server) still store each entry once', async () => {
    const owner = db.newOwner();
    const { stripe, bank, connection } = await setup(owner);
    // A second connection record on the same accounts stands in for another server: its lock is separate.
    const second = await makeConnection(owner, stripe, bank);

    await Promise.all([syncConnection(connection), syncConnection(second)]);

    assert.equal(await Transaction.countDocuments({ account: stripe._id }), 4);
    assert.equal(await Transaction.countDocuments({ account: bank._id }), 1);
    const leg = await Transaction.findOne({ importedId: 'stripe:txn_payout:payout' });
    const deposit = await Transaction.findOne({ account: bank._id });
    assert.equal(String(leg.transferId), String(deposit.transferId));
});

test('a payout leg that two runs both load is paired once, with one deposit', async () => {
    const owner = db.newOwner();
    const { stripe, bank, connection } = await setup(owner);
    stripeEntries = [];
    await insertLeg(owner, stripe._id, 2);

    const results = await Promise.all([reconcilePayouts(connection, []), reconcilePayouts(connection, [])]);

    assert.equal(results[0] + results[1], 1, 'exactly one run paired it');
    const deposits = await Transaction.find({ account: bank._id });
    assert.equal(deposits.length, 1);
    const leg = await Transaction.findOne({ importedId: 'stripe:txn_p2:payout' });
    assert.equal(String(leg.transferId), String(deposits[0].transferId));
});

test('a run that stopped after adding the deposit but before linking the payout finishes the job next time', async () => {
    const owner = db.newOwner();
    const { stripe, bank, connection } = await setup(owner);
    await insertLeg(owner, stripe._id, 3);
    const orphanTransferId = new mongoose.Types.ObjectId();
    await Transaction.collection.insertOne({
        owner, account: bank._id, date: new Date(), amountCents: 5000, cleared: 'cleared', syncKey: 'stripe:txn_p3:payout:bank',
        transferId: orphanTransferId, transferAccount: stripe._id
    });

    assert.equal(await reconcilePayouts(connection, []), 1);

    assert.equal(await Transaction.countDocuments({ account: bank._id }), 1, 'no second deposit');
    const leg = await Transaction.findOne({ importedId: 'stripe:txn_p3:payout' });
    assert.equal(String(leg.transferId), String(orphanTransferId));
});

test('with bank deposits imported, one bank deposit is never paired with two payouts', async () => {
    const owner = db.newOwner();
    const { stripe, bank, connection } = await setup(owner, { bankDepositsImported: true });
    await insertLeg(owner, stripe._id, 4);
    await insertLeg(owner, stripe._id, 5);
    await Transaction.collection.insertOne({ owner, account: bank._id, date: new Date(), amountCents: 5000, cleared: 'cleared', transferId: null, transferAccount: null });

    const results = await Promise.all([reconcilePayouts(connection, []), reconcilePayouts(connection, [])]);

    assert.equal(results[0] + results[1], 1);
    const legs = await Transaction.find({ account: stripe._id, transferId: { $ne: null } });
    assert.equal(legs.length, 1, 'only one payout was paired');
    const deposit = await Transaction.findOne({ account: bank._id });
    assert.equal(String(deposit.transferId), String(legs[0].transferId));
});

test('a later sync adds nothing new', async () => {
    const owner = db.newOwner();
    const { stripe, bank, connection } = await setup(owner);
    await syncConnection(connection);

    const again = await syncConnection(await connectionsDb.findById(connection._id, owner));

    assert.equal(again.created, 0);
    assert.equal(again.linkedPayouts, 0);
    assert.equal(await Transaction.countDocuments({ account: stripe._id }), 4);
    assert.equal(await Transaction.countDocuments({ account: bank._id }), 1);
});
