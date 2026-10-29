const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

// The controller destructures verifyKey when it loads, so the fake goes in first.
require('../services/stripe/stripeClient').verifyKey = async () => ({});

const Account = require('../models/account');
const StripeConnection = require('../models/stripeConnection');
const connectionsDb = require('../services/database/stripeConnections');
const controller = require('../controllers/stripeController');
const { fakeRes, stub } = require('./helpers');
const db = require('./dbHelpers');

// "Create a new account for it" on the Stripe form: the account must exist only if the whole form was accepted and
// saved.

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(db.reset);

const KEY = 'rk_test_abcdefghijklmnop';
const call = async (fn, owner, { params = {}, body = {} } = {}) => {
    const res = fakeRes();
    await fn({ params, body, session: { userId: owner } }, res);
    return res;
};
const unknownId = () => String(new mongoose.Types.ObjectId());

test('a new account is not left behind when another field is rejected', async () => {
    const owner = db.newOwner();
    for (const bad of [{ incomeCategory: unknownId() }, { feeCategory: unknownId() }, { payoutAccount: unknownId() }]) {
        const res = await call(controller.create, owner, { body: { key: KEY, newAccount: { name: 'Stripe balance' }, ...bad } });
        assert.equal(res.statusCode, 400);
    }
    assert.equal(await Account.countDocuments({ owner }), 0);
    assert.equal(await StripeConnection.countDocuments({ owner }), 0);
});

test('a valid form creates the off-budget account and the connection together', async () => {
    const owner = db.newOwner();
    const res = await call(controller.create, owner, { body: { key: KEY, newAccount: { name: 'Stripe balance' } } });
    assert.equal(res.statusCode, 201);
    const accounts = await Account.find({ owner });
    assert.equal(accounts.length, 1);
    assert.equal(accounts[0].onBudget, false);
    assert.equal(String((await StripeConnection.findOne({ owner })).account), String(accounts[0]._id));
});

test('update with a new account and a bad category adds no account', async () => {
    const owner = db.newOwner();
    const first = await call(controller.create, owner, { body: { key: KEY, newAccount: { name: 'Stripe balance' } } });
    const res = await call(controller.update, owner, { params: { id: String(first.body.id) }, body: { newAccount: { name: 'Second' }, incomeCategory: unknownId() } });
    assert.equal(res.statusCode, 400);
    assert.equal(await Account.countDocuments({ owner }), 1);
});

test('the new account is removed again if saving the connection fails', async (t) => {
    const owner = db.newOwner();
    stub(t, connectionsDb, 'create', async () => { throw new Error('write failed'); });
    await assert.rejects(() => call(controller.create, owner, { body: { key: KEY, newAccount: { name: 'Stripe balance' } } }), /write failed/);
    assert.equal(await Account.countDocuments({ owner }), 0);
});
