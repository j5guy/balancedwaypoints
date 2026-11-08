const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

// The controller destructures verifyKey when it loads, so the fake goes in first.
require('../services/stripe/stripeClient').verifyKey = async () => ({});

const Transaction = require('../models/transaction');
const StripeConnection = require('../models/stripeConnection');
const accountsDb = require('../services/database/accounts');
const transactionsDb = require('../services/database/transactions');
const controller = require('../controllers/stripeController');
const { reconcilePayouts } = require('../services/stripe/syncService');
const { fakeRes } = require('./helpers');
const db = require('./dbHelpers');

// The payout account is where Stripe pays out to. It must be a different account from the one mirroring the Stripe
// balance (however the form reaches that state), and a deleted one must not make every sync write orphan rows.

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(db.reset);

const KEY = 'rk_test_abcdefghijklmnop';
const call = async (fn, owner, { params = {}, body = {} } = {}) => {
    const res = fakeRes();
    await fn({ params, body, session: { userId: owner } }, res);
    return res;
};
const makeAccount = (owner, name, extra = {}) => accountsDb.create({ owner, name, type: 'other', onBudget: false, startingBalanceCents: 0, ...extra });

async function connected(owner) {
    const stripe = await makeAccount(owner, 'Stripe balance');
    const bank = await makeAccount(owner, 'Bank');
    const res = await call(controller.create, owner, { body: { key: KEY, account: String(stripe._id), payoutAccount: String(bank._id) } });
    assert.equal(res.statusCode, 201);
    return { stripe, bank, id: String(res.body.id) };
}

test('changing only the Stripe account to the current payout account is refused', async () => {
    const owner = db.newOwner();
    const { stripe, bank, id } = await connected(owner);

    const res = await call(controller.update, owner, { params: { id }, body: { account: String(bank._id) } });

    assert.equal(res.statusCode, 400);
    assert.match(res.body.error, /different account/);
    const saved = await StripeConnection.findById(id);
    assert.equal(String(saved.account), String(stripe._id));
    assert.equal(String(saved.payoutAccount), String(bank._id));
});

test('changing only the payout account to the Stripe account is still refused', async () => {
    const owner = db.newOwner();
    const { stripe, id } = await connected(owner);

    const res = await call(controller.update, owner, { params: { id }, body: { payoutAccount: String(stripe._id) } });

    assert.equal(res.statusCode, 400);
});

test('moving both to different accounts, or clearing the payout account, is accepted', async () => {
    const owner = db.newOwner();
    const { bank, id } = await connected(owner);
    const other = await makeAccount(owner, 'Savings');

    let res = await call(controller.update, owner, { params: { id }, body: { account: String(bank._id), payoutAccount: String(other._id) } });
    assert.equal(res.statusCode, 200);

    res = await call(controller.update, owner, { params: { id }, body: { payoutAccount: null } });
    assert.equal(res.statusCode, 200);
    res = await call(controller.update, owner, { params: { id }, body: { account: String(other._id) } });
    assert.equal(res.statusCode, 200);
});

test('force-deleting the payout account clears it from the Stripe connection', async () => {
    const owner = db.newOwner();
    const { bank, id } = await connected(owner);
    await accountsDb.update(bank._id, { closed: true }, owner);

    await accountsDb.forceRemove(bank._id, owner);

    const saved = await StripeConnection.findById(id);
    assert.equal(saved.payoutAccount, null);
    assert.ok(saved.account, 'the Stripe account is untouched');
});

async function payoutLeg(owner, account) {
    return transactionsDb.create({
        owner, account, date: new Date(), amountCents: -5000, cleared: 'cleared', notes: 'Stripe payout', importedId: 'stripe:po_1:payout'
    });
}

test('with the payout account gone, payouts are left alone and the sync says why', async () => {
    const owner = db.newOwner();
    const { stripe, bank, id } = await connected(owner);
    await payoutLeg(owner, stripe._id);
    // Deleted behind the connection's back (an install from before the cleanup, or a restore).
    await accountsDb.update(bank._id, { closed: true }, owner);
    await mongoose.connection.collection('accounts').deleteOne({ _id: bank._id });
    const before = await Transaction.countDocuments({});
    const warnings = [];

    const linked = await reconcilePayouts(await StripeConnection.findById(id), warnings);

    assert.equal(linked, 0);
    assert.match(warnings.join(' '), /payout account no longer exists/);
    assert.equal(await Transaction.countDocuments({}), before, 'no deposit was written to the missing account');
    const leg = await Transaction.findOne({ importedId: 'stripe:po_1:payout' });
    assert.equal(leg.transferAccount, null);
    assert.equal(leg.transferId, null);
});

test('a connection already saved with the same account for both pairs nothing', async () => {
    const owner = db.newOwner();
    const { stripe } = await connected(owner);
    await payoutLeg(owner, stripe._id);
    const bad = await StripeConnection.findOne({ owner });
    bad.payoutAccount = bad.account;
    const before = await Transaction.countDocuments({});
    const warnings = [];

    assert.equal(await reconcilePayouts(bad, warnings), 0);

    assert.match(warnings.join(' '), /same as the Stripe account/);
    assert.equal(await Transaction.countDocuments({}), before);
});

test('with a real, different payout account a payout still becomes a transfer with a deposit', async () => {
    const owner = db.newOwner();
    const { stripe, bank, id } = await connected(owner);
    await payoutLeg(owner, stripe._id);
    await StripeConnection.updateOne({ _id: id }, { bankDepositsImported: false });

    const linked = await reconcilePayouts(await StripeConnection.findById(id), []);

    assert.equal(linked, 1);
    const deposit = await Transaction.findOne({ account: bank._id });
    assert.equal(deposit.amountCents, 5000);
    assert.equal(String(deposit.transferAccount), String(stripe._id));
});
