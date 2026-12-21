const test = require('node:test');
const assert = require('node:assert/strict');
const Transaction = require('../models/transaction');
const transactions = require('../services/database/transactions');
const accountShares = require('../services/database/accountShares');
const controller = require('../controllers/transactionsController');
const { fakeRes, stub } = require('./helpers');

// The two legs of a transfer are saved as a unit: if one fails, no half-pair may be left behind, and converting a
// transaction to a transfer must not lose the original when creating the pair fails.

const OWNER = 'owner-1';
const duplicate = () => Object.assign(new Error('E11000 duplicate key'), { code: 11000 });

test('when the second leg fails, whatever was saved for that transfer is deleted and the error is rethrown', async (t) => {
    const deleted = [];
    stub(t, Transaction, 'insertMany', async () => { throw duplicate(); });
    stub(t, Transaction, 'deleteMany', (filter) => ({ exec: async () => { deleted.push(filter); return {}; } }));

    await assert.rejects(transactions.insertPair([{}, {}], 'transfer-1', OWNER), (err) => err.code === 11000);
    assert.deepEqual(deleted, [{ transferId: 'transfer-1', owner: OWNER }]);
});

test('the cleanup is scoped to this call\'s own transfer id, so another run\'s pair is untouched', async (t) => {
    const filters = [];
    stub(t, Transaction, 'insertMany', async () => { throw duplicate(); });
    stub(t, Transaction, 'deleteMany', (filter) => ({ exec: async () => { filters.push(filter); return {}; } }));

    await assert.rejects(transactions.insertPair([{}, {}], 'run-b', OWNER));
    assert.equal(filters.length, 1);
    assert.equal(filters[0].transferId, 'run-b');
});

test('a successful insert returns both legs and deletes nothing', async (t) => {
    let deletes = 0;
    stub(t, Transaction, 'insertMany', async (docs, options) => { assert.equal(options.ordered, true); return docs; });
    stub(t, Transaction, 'deleteMany', () => { deletes++; return { exec: async () => ({}) }; });

    const legs = await transactions.insertPair([{ a: 1 }, { b: 2 }], 'transfer-2', OWNER);
    assert.equal(legs.length, 2);
    assert.equal(deletes, 0);
});

test('a failing cleanup does not hide the original error', async (t) => {
    stub(t, Transaction, 'insertMany', async () => { throw duplicate(); });
    stub(t, Transaction, 'deleteMany', () => ({ exec: async () => { throw new Error('db down'); } }));

    await assert.rejects(transactions.insertPair([{}, {}], 'transfer-3', OWNER), (err) => err.code === 11000);
});

test('convert to transfer leaves the original alone when adding the other side fails', async (t) => {
    let changed = 0;
    stub(t, accountShares, 'resolveAccountAccess', async () => ({ role: 'owner', ownerId: OWNER }));
    stub(t, transactions, 'findByIdRaw', async () => ({ _id: 't1', account: 'acct-1', amountCents: -500, date: new Date(), splits: [], notes: '' }));
    stub(t, transactions, 'convertToTransfer', async () => { throw duplicate(); });
    stub(t, transactions, 'remove', async () => { changed++; return {}; });

    const res = fakeRes();
    await assert.rejects(controller.convertToTransfer({ params: { id: 't1' }, body: { toAccount: 'acct-2' }, session: { userId: OWNER } }, res));
    assert.equal(changed, 0);
});
