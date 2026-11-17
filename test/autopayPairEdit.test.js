const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

process.env.sessionSecret = process.env.sessionSecret || 'test-session-secret';

const Account = require('../models/account');
const Category = require('../models/category');
const Tag = require('../models/tag');
const Transaction = require('../models/transaction');
const transactionsDb = require('../services/database/transactions');
const payeesDb = require('../services/database/payees');
const controller = require('../controllers/transactionsController');
const { fakeRes } = require('./helpers');
const db = require('./dbHelpers');

// An autopay pair is linked like a transfer but its billed leg carries a payee, category (or split lines), project and tags.
// The transfer branch let the amount change while rejecting the split lines, so an edited amount left the lines at the old
// total (budget activity follows the lines, balances the amount) with no way to fix it from the register.

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(db.reset);

const DATE = new Date('2026-03-05T00:00:00.000Z');

async function world() {
    const owner = db.newOwner();
    const group = new mongoose.Types.ObjectId();
    const utilities = await Category.create({ owner, name: 'Utilities', group });
    const internet = await Category.create({ owner, name: 'Internet', group });
    const card = await Account.create({ owner, name: 'Card' });
    const checking = await Account.create({ owner, name: 'Checking' });
    const payee = await payeesDb.create({ owner, name: 'Telco' });
    const tag = await Tag.create({ owner, name: 'home' });
    const lines = (a, b) => [{ category: String(utilities._id), amountCents: a }, { category: String(internet._id), amountCents: b }];

    async function post(extra = {}) {
        const { draft, bill } = await transactionsDb.createAutopayOccurrence({
            owner, account: card._id, autopayFromAccount: checking._id, date: DATE, amountCents: -10000, payee: payee._id, notes: '', tags: [], ...extra
        });
        return { draft, bill };
    }
    return { owner, utilities, internet, card, checking, payee, tag, lines, post };
}

const call = async (owner, id, body) => {
    const res = fakeRes();
    await controller.update({ params: { id: String(id) }, body, query: {}, session: { userId: owner } }, res);
    return res;
};
const reload = (id) => Transaction.findById(id).lean();
const sumOf = (txn) => txn.splits.reduce((s, l) => s + l.amountCents, 0);

test('changing the amount on the draft leg scales the bill\'s split lines to match, in one step', async () => {
    const { owner, lines, post } = await world();
    const { draft, bill } = await post({ splits: lines(-6000, -4000) });

    const res = await call(owner, draft._id, { amountCents: 12000 });

    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    const b = await reload(bill._id);
    const d = await reload(draft._id);
    assert.equal(b.amountCents, -12000);
    assert.equal(d.amountCents, -12000);
    assert.deepEqual(b.splits.map((s) => s.amountCents), [-7200, -4800]);
    assert.equal(sumOf(b), b.amountCents, 'the lines add up to the amount');
});

test('the same on the bill leg', async () => {
    const { owner, lines, post } = await world();
    const { bill } = await post({ splits: lines(-6000, -4000) });

    const res = await call(owner, bill._id, { amountCents: -9000 });

    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    const b = await reload(bill._id);
    assert.equal(b.amountCents, -9000);
    assert.equal(sumOf(b), -9000);
});

test('the lines scaled to an amount that does not divide evenly still add up exactly', async () => {
    const { owner, lines, post } = await world();
    const { bill } = await post({ amountCents: -10000, splits: [...lines(-3333, -3333), { category: lines(0, 0)[0].category, amountCents: -3334 }] });

    await call(owner, bill._id, { amountCents: -5000 });

    const b = await reload(bill._id);
    assert.equal(b.amountCents, -5000);
    assert.equal(sumOf(b), -5000);
});

test('amount and split lines sent together are applied as sent when they add up, and refused when they do not', async () => {
    const { owner, lines, post } = await world();
    const { bill } = await post({ splits: lines(-6000, -4000) });

    const ok = await call(owner, bill._id, { amountCents: -12000, splits: lines(-5000, -7000) });
    assert.equal(ok.statusCode, 200, JSON.stringify(ok.body));
    assert.deepEqual((await reload(bill._id)).splits.map((s) => s.amountCents), [-5000, -7000]);

    const bad = await call(owner, bill._id, { amountCents: -15000, splits: lines(-5000, -7000) });
    assert.equal(bad.statusCode, 400);
    assert.match(bad.body.error, /add up/);
    assert.equal((await reload(bill._id)).amountCents, -12000, 'nothing changed');
});

test('split lines alone that no longer add up to the bill are refused', async () => {
    const { owner, lines, post } = await world();
    const { bill } = await post({ splits: lines(-6000, -4000) });

    assert.equal((await call(owner, bill._id, { splits: lines(-6000, -3000) })).statusCode, 400);
});

test('the payee, category, project and tags of the billed leg can be corrected', async () => {
    const { owner, utilities, tag, post } = await world();
    const other = await payeesDb.create({ owner, name: 'Water Co' });
    const { bill, draft } = await post({ category: undefined });

    const res = await call(owner, bill._id, { payee: String(other._id), category: String(utilities._id), tags: [String(tag._id)] });

    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    const b = await reload(bill._id);
    assert.equal(String(b.payee), String(other._id));
    assert.equal(String(b.category), String(utilities._id));
    assert.deepEqual(b.tags.map(String), [String(tag._id)]);
    const d = await reload(draft._id);
    assert.equal(d.payee, null, 'the draft leg stays bare');
});

test('turning a plain bill into a split one, and back', async () => {
    const { owner, utilities, lines, post } = await world();
    const { bill } = await post({ category: utilities._id });

    const split = await call(owner, bill._id, { splits: lines(-6000, -4000) });
    assert.equal(split.statusCode, 200, JSON.stringify(split.body));
    let b = await reload(bill._id);
    assert.equal(b.category, null);
    assert.equal(sumOf(b), -10000);

    const plain = await call(owner, bill._id, { splits: [], category: String(utilities._id) });
    assert.equal(plain.statusCode, 200, JSON.stringify(plain.body));
    b = await reload(bill._id);
    assert.deepEqual(b.splits, []);
    assert.equal(String(b.category), String(utilities._id));
});

test('categories, payees and tags that are not the owner\'s are refused', async () => {
    const { owner, post } = await world();
    const stranger = db.newOwner();
    const theirs = await Category.create({ owner: stranger, name: 'Theirs', group: new mongoose.Types.ObjectId() });
    const { bill } = await post();

    const res = await call(owner, bill._id, { category: String(theirs._id) });

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.error, 'Unknown category');
});

test('payee, category and splits can\'t be edited from the draft leg, nor the accounts changed', async () => {
    const { owner, utilities, post } = await world();
    const { draft, bill } = await post();

    const res = await call(owner, draft._id, { category: String(utilities._id) });
    assert.equal(res.statusCode, 400);
    assert.match(res.body.error, /billed account/);
    assert.equal((await call(owner, bill._id, { account: String(draft.account) })).statusCode, 400);
});

test('a plain transfer still takes only date, amount, notes and cleared', async () => {
    const { owner, card, checking, utilities } = await world();
    const { outgoing } = await transactionsDb.createTransfer({ owner, fromAccount: card._id, toAccount: checking._id, date: DATE, amountCents: -5000, notes: '' });

    const res = await call(owner, outgoing._id, { category: String(utilities._id) });
    assert.equal(res.statusCode, 400);
    assert.match(res.body.error, /Only date, amount, notes/);

    const amount = await call(owner, outgoing._id, { amountCents: 7000 });
    assert.equal(amount.statusCode, 200, JSON.stringify(amount.body));
});

test('split lines that add up to zero can\'t be scaled, so the new amount needs new lines', async () => {
    const { owner, lines, post } = await world();
    const { bill } = await post({ amountCents: 0, splits: lines(5000, -5000) });

    const res = await call(owner, bill._id, { amountCents: 4000 });

    assert.equal(res.statusCode, 400);
    assert.match(res.body.error, /Send the split lines too/);
});

test('an autopay bill with no split lines changes amount as before, with nothing to scale', async () => {
    const { owner, utilities, post } = await world();
    const { bill, draft } = await post({ category: utilities._id });

    const res = await call(owner, draft._id, { amountCents: 8000 });

    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    assert.equal((await reload(bill._id)).amountCents, -8000);
    assert.deepEqual((await reload(bill._id)).splits, []);
});

test('scaleCents: exact totals, proportions kept, signs handled', () => {
    const { scaleCents } = transactionsDb;
    assert.deepEqual(scaleCents([-6000, -4000], -12000), [-7200, -4800]);
    assert.equal(scaleCents([-3333, -3333, -3334], -5000).reduce((a, b) => a + b, 0), -5000);
    assert.equal(scaleCents([1, 1, 1], 100).reduce((a, b) => a + b, 0), 100);
    assert.equal(scaleCents([7, 13, 29], -1).reduce((a, b) => a + b, 0), -1);
    assert.equal(scaleCents([5000, -5000], 100), null, 'no proportions to keep');
    assert.equal(scaleCents([-4000, -6000], -1e12 - 7).reduce((a, b) => a + b, 0), -1e12 - 7, 'large amounts stay exact');
});
