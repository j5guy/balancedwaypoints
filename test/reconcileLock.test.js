const test = require('node:test');
const assert = require('node:assert/strict');
const transactions = require('../services/database/transactions');
const accountShares = require('../services/database/accountShares');
const controller = require('../controllers/transactionsController');
const { fakeRes, stub } = require('./helpers');

// A reconciled transaction is already counted in the account's reconcile checkpoint, so changing its amount or
// date, moving it or deleting it must be refused until it is unreconciled.

const OWNER = 'owner-1';
const reconciled = { _id: 't1', account: 'acct-1', owner: OWNER, amountCents: -2500, date: new Date('2026-03-10T00:00:00.000Z'), cleared: 'reconciled', splits: [] };

function world(t, existing, { pairReconciled = false } = {}) {
    const calls = { update: [], remove: 0, removePair: 0, updatePair: 0 };
    stub(t, accountShares, 'resolveAccountAccess', async () => ({ role: 'owner', ownerId: OWNER }));
    stub(t, transactions, 'findByIdRaw', async () => existing);
    stub(t, transactions, 'transferHasReconciledLeg', async () => pairReconciled);
    stub(t, transactions, 'update', async (id, data) => { calls.update.push(data); return { ...existing, ...data }; });
    stub(t, transactions, 'remove', async () => { calls.remove++; });
    stub(t, transactions, 'removeTransferPair', async () => { calls.removePair++; });
    stub(t, transactions, 'updateTransferPair', async () => { calls.updatePair++; return [{}, {}]; });
    stub(t, transactions, 'findById', async () => existing);
    return calls;
}

const call = async (fn, body = {}) => {
    const res = fakeRes();
    res.end = () => res;
    await fn({ params: { id: 't1' }, body, session: { userId: OWNER } }, res);
    return res;
};

test('a reconciled transaction refuses a new amount, date or account', async (t) => {
    const calls = world(t, reconciled);
    for (const body of [{ amountCents: -3000 }, { date: '2026-03-11' }, { account: 'acct-2' }]) {
        const res = await call(controller.update, body);
        assert.equal(res.statusCode, 400);
        assert.match(res.body.error, /Unreconcile it first/);
    }
    assert.equal(calls.update.length, 0);
});

test('a reconciled transaction still accepts unchanged values and other edits', async (t) => {
    const calls = world(t, reconciled);
    const res = await call(controller.update, { amountCents: -2500, date: '2026-03-10', notes: 'checked' });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(Object.keys(calls.update[0]).sort(), ['amountCents', 'date', 'notes']);
});

test('a reconciled transaction cannot be deleted', async (t) => {
    const calls = world(t, reconciled);
    const res = await call(controller.remove);
    assert.equal(res.statusCode, 400);
    assert.equal(calls.remove, 0);
});

test('an unreconciled transaction can still be changed and deleted', async (t) => {
    const calls = world(t, { ...reconciled, cleared: 'cleared' });
    assert.equal((await call(controller.update, { amountCents: -3000 })).statusCode, 200);
    assert.equal((await call(controller.remove)).statusCode, 204);
    assert.equal(calls.remove, 1);
});

test('a transfer whose other leg is reconciled refuses an amount change and a delete', async (t) => {
    const leg = { ...reconciled, cleared: 'cleared', transferId: 'tr-1', transferAccount: 'acct-2' };
    const calls = world(t, leg, { pairReconciled: true });
    const edit = await call(controller.update, { amountCents: -3000 });
    assert.equal(edit.statusCode, 400);
    assert.equal((await call(controller.remove)).statusCode, 400);
    assert.equal(calls.updatePair, 0);
    assert.equal(calls.removePair, 0);
    // A note on a transfer is not a balance change.
    assert.equal((await call(controller.update, { notes: 'rent' })).statusCode, 200);
});
