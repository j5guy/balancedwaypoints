const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const Account = require('../models/account');
const Transaction = require('../models/transaction');
const accountShares = require('../services/database/accountShares');
const controller = require('../controllers/transactionsController');
const db = require('./dbHelpers');
const { fakeRes, stub } = require('./helpers');

// Reconcile end to end against a real database: finishing a session, unreconciling, editing and deleting
// reconciled rows, and double submits, all judged by Account.lastReconciledBalanceCents (the checkpoint the next
// session starts from).

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(db.reset);

// An account starting at $1,000.00 with three cleared transactions: +500.00, -200.00 and -50.00.
async function world(t) {
    const owner = db.newOwner();
    stub(t, accountShares, 'resolveAccountAccess', async () => ({ role: 'owner', ownerId: owner }));
    const account = await Account.create({ owner, name: 'Checking', startingBalanceCents: 100000 });
    const make = (amountCents, day) => Transaction.create({
        owner, account: account._id, date: new Date(`2026-03-${day}T00:00:00.000Z`), amountCents, cleared: 'cleared'
    });
    const [paycheck, rent, coffee] = [await make(50000, '02'), await make(-20000, '05'), await make(-5000, '10')];
    return { owner, account, paycheck, rent, coffee, make };
}

const call = async (fn, owner, { params = {}, body = {}, query = {} } = {}) => {
    const res = fakeRes();
    res.end = () => res;
    await fn({ params, body, query, session: { userId: owner } }, res);
    return res;
};
const finish = (owner, account, ids, statementBalanceCents) => call(controller.finishReconcile, owner, {
    body: { account: String(account._id), statementDate: '2026-03-31', statementBalanceCents, transactionIds: ids.map(String) }
});
const checkpoint = async (account) => (await Account.findById(account._id)).lastReconciledBalanceCents;
const clearedOf = async (tx) => (await Transaction.findById(tx._id)).cleared;

test('finishing a session reconciles the rows and moves the checkpoint to the statement balance', async (t) => {
    const { owner, account, paycheck, rent, coffee } = await world(t);

    const res = await finish(owner, account, [paycheck._id, rent._id, coffee._id], 125000);

    assert.equal(res.statusCode, 200);
    assert.equal(await checkpoint(account), 125000);
    for (const tx of [paycheck, rent, coffee]) assert.equal(await clearedOf(tx), 'reconciled');
});

test('a statement that does not match the selection is refused and changes nothing', async (t) => {
    const { owner, account, paycheck, rent } = await world(t);

    const res = await finish(owner, account, [paycheck._id, rent._id], 125000);

    assert.equal(res.statusCode, 400);
    assert.equal(await checkpoint(account), null);
    assert.equal(await clearedOf(paycheck), 'cleared');
});

test('submitting the same finished session again is refused and the checkpoint stays put', async (t) => {
    const { owner, account, paycheck, rent, coffee } = await world(t);
    const ids = [paycheck._id, rent._id, coffee._id];
    await finish(owner, account, ids, 125000);

    const again = await finish(owner, account, ids, 125000);

    assert.equal(again.statusCode, 400);
    assert.equal(await checkpoint(account), 125000);
});

test('two identical submits at the same time reconcile once', async (t) => {
    const { owner, account, paycheck, rent, coffee } = await world(t);
    const ids = [paycheck._id, rent._id, coffee._id];

    const [a, b] = await Promise.all([finish(owner, account, ids, 125000), finish(owner, account, ids, 125000)]);

    assert.equal([a, b].filter((r) => r.statusCode === 200).length, 1);
    assert.ok([a, b].filter((r) => r.statusCode !== 200).every((r) => r.statusCode === 400 || r.statusCode === 409));
    assert.equal(await checkpoint(account), 125000);
    for (const tx of [paycheck, rent, coffee]) assert.equal(await clearedOf(tx), 'reconciled');
});

test('a second session starts from the first one\'s checkpoint', async (t) => {
    const { owner, account, paycheck, rent, coffee, make } = await world(t);
    await finish(owner, account, [paycheck._id, rent._id, coffee._id], 125000);
    const bonus = await make(1000, '20');
    const fee = await make(-300, '21');

    const res = await finish(owner, account, [bonus._id, fee._id], 125700);

    assert.equal(res.statusCode, 200);
    assert.equal(await checkpoint(account), 125700);
});

test('unreconcile backs the amount out of the checkpoint, once', async (t) => {
    const { owner, account, paycheck, rent, coffee } = await world(t);
    await finish(owner, account, [paycheck._id, rent._id, coffee._id], 125000);

    const first = await call(controller.unreconcile, owner, { params: { id: String(rent._id) } });
    const second = await call(controller.unreconcile, owner, { params: { id: String(rent._id) } });

    assert.equal(first.statusCode, 200);
    assert.equal(second.statusCode, 400);
    assert.equal(await checkpoint(account), 145000);   // 125000 - (-20000)
    assert.equal(await clearedOf(rent), 'cleared');
    assert.equal(await clearedOf(paycheck), 'reconciled');
});

test('two unreconciles at the same time of the same row back it out once', async (t) => {
    const { owner, account, paycheck, rent, coffee } = await world(t);
    await finish(owner, account, [paycheck._id, rent._id, coffee._id], 125000);

    const results = await Promise.all([
        call(controller.unreconcile, owner, { params: { id: String(rent._id) } }),
        call(controller.unreconcile, owner, { params: { id: String(rent._id) } })
    ]);

    assert.equal(results.filter((r) => r.statusCode === 200).length, 1);
    assert.equal(await checkpoint(account), 145000);
});

test('unreconciling two different rows at the same time keeps both adjustments', async (t) => {
    const { owner, account, paycheck, rent, coffee } = await world(t);
    await finish(owner, account, [paycheck._id, rent._id, coffee._id], 125000);

    await Promise.all([
        call(controller.unreconcile, owner, { params: { id: String(rent._id) } }),
        call(controller.unreconcile, owner, { params: { id: String(coffee._id) } })
    ]);

    assert.equal(await checkpoint(account), 150000);   // 125000 + 20000 + 5000
});

test('a reconciled row cannot change amount or date or be deleted, but notes can be edited', async (t) => {
    const { owner, account, paycheck, rent, coffee } = await world(t);
    await finish(owner, account, [paycheck._id, rent._id, coffee._id], 125000);
    const params = { id: String(rent._id) };

    const amount = await call(controller.update, owner, { params, body: { amountCents: -25000 } });
    const date = await call(controller.update, owner, { params, body: { date: '2026-03-06' } });
    const del = await call(controller.remove, owner, { params });
    const notes = await call(controller.update, owner, { params, body: { notes: 'March rent' } });

    assert.equal(amount.statusCode, 400);
    assert.equal(date.statusCode, 400);
    assert.equal(del.statusCode, 400);
    assert.equal(notes.statusCode, 200);
    const stored = await Transaction.findById(rent._id);
    assert.equal(stored.amountCents, -20000);
    assert.equal(await checkpoint(account), 125000);
});

test('after unreconciling, the row can be edited and deleted and the checkpoint stays consistent', async (t) => {
    const { owner, account, paycheck, rent, coffee } = await world(t);
    await finish(owner, account, [paycheck._id, rent._id, coffee._id], 125000);
    await call(controller.unreconcile, owner, { params: { id: String(rent._id) } });
    const params = { id: String(rent._id) };

    const edit = await call(controller.update, owner, { params, body: { amountCents: -25000 } });
    const del = await call(controller.remove, owner, { params });

    assert.equal(edit.statusCode, 200);
    assert.equal(del.statusCode, 204);
    assert.equal(await Transaction.findById(rent._id), null);
    assert.equal(await checkpoint(account), 145000);
});

test('create and update cannot set a row to reconciled, and the checkpoint stays put', async (t) => {
    const { owner, account, paycheck, rent } = await world(t);
    await finish(owner, account, [paycheck._id], 150000);
    assert.equal(await checkpoint(account), 150000);

    const created = await call(controller.create, owner, {
        body: { account: String(account._id), date: '2026-03-12', amountCents: -1000, cleared: 'reconciled' }
    });
    assert.equal(created.statusCode, 400);
    assert.match(created.body.error, /Reconcile/);
    assert.equal(await Transaction.countDocuments({ owner, account: account._id }), 3);

    const updated = await call(controller.update, owner, { params: { id: String(rent._id) }, body: { cleared: 'reconciled' } });
    assert.equal(updated.statusCode, 400);
    assert.equal(await clearedOf(rent), 'cleared');
    assert.equal(await checkpoint(account), 150000);

    // Nor can a row be reconciled through the field, then unreconciled to drift the checkpoint.
    const bad = await call(controller.create, owner, { body: { account: String(account._id), date: '2026-03-12', amountCents: -1000, cleared: 'bogus' } });
    assert.equal(bad.statusCode, 400);
});

test('a transfer leg cannot be set to reconciled by an edit', async (t) => {
    const { owner, account } = await world(t);
    const other = await Account.create({ owner, name: 'Savings' });
    const [leg] = await Transaction.create([
        { owner, account: account._id, date: new Date('2026-03-12T00:00:00.000Z'), amountCents: -1000, cleared: 'cleared', transferId: new (require('mongoose').Types.ObjectId)(), transferAccount: other._id }
    ]);
    const res = await call(controller.update, owner, { params: { id: String(leg._id) }, body: { cleared: 'reconciled' } });
    assert.equal(res.statusCode, 400);
    assert.equal(await clearedOf(leg), 'cleared');
});

test('an edit that loses a race with a finishing reconcile is refused instead of overwriting the row', async (t) => {
    const { owner, account, rent } = await world(t);
    const transactionsDb = require('../services/database/transactions');
    const realFind = transactionsDb.findByIdRaw;
    // The controller reads the row as 'cleared', then a reconcile finishes before its write lands.
    stub(t, transactionsDb, 'findByIdRaw', async (id) => {
        const row = await realFind(id);
        await finish(owner, account, [rent._id], 80000);
        return { ...row.toObject(), cleared: 'cleared' };
    });
    const res = await call(controller.update, owner, { params: { id: String(rent._id) }, body: { amountCents: -9999 } });
    assert.equal(res.statusCode, 409);
    assert.equal((await Transaction.findById(rent._id)).amountCents, -20000);
});
