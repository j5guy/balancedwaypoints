const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

// syncService and the controller destructure fetchAccounts when they load, so the fake goes in first.
const client = require('../services/simplefin/simplefinClient');
const bank = { accounts: [], calls: 0, delayMs: 0, fail: false };
client.fetchAccounts = async (accessUrl, { accountIds } = {}) => {
    bank.calls++;
    if (bank.fail) throw new Error('bridge down');
    if (bank.delayMs) await new Promise((r) => setTimeout(r, bank.delayMs));
    return { accounts: bank.accounts.filter((a) => !accountIds || accountIds.includes(a.id)), errors: [] };
};

const Account = require('../models/account');
const Transaction = require('../models/transaction');
const SimplefinConnection = require('../models/simplefinConnection');
const { syncConnection, syncAccount } = require('../services/simplefin/syncService');
const controller = require('../controllers/simplefinController');
const { encrypt } = require('../utils/secretCrypto');
const { fakeRes } = require('./helpers');
const db = require('./dbHelpers');

// SimpleFIN sync and linking against a real database: overlapping syncs store each bank transaction once, and a
// bank account can feed only one local account.

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(() => {
    bank.calls = 0;
    bank.delayMs = 0;
    bank.fail = false;
    bank.accounts = [
        { id: 'X', name: 'Bank checking', balance: '100.00', 'balance-date': 1760000000, transactions: [
            { id: 't1', posted: 1759000000, amount: '-5.00', payee: 'Coffee' },
            { id: 't2', posted: 1759100000, amount: '-7.50', payee: 'Lunch' }
        ] },
        { id: 'Y', name: 'Bank savings', balance: '500.00', 'balance-date': 1760000000, transactions: [] }
    ];
    return db.reset();
});

async function world() {
    const owner = db.newOwner();
    const { iv, ciphertext } = encrypt('https://user:pass@bridge.example.com/simplefin', owner);
    const connection = await SimplefinConnection.create({ owner, accessUrlIv: iv, accessUrlCiphertext: ciphertext });
    return { owner, connection };
}

const link = async (owner, connection, body) => {
    const res = fakeRes();
    await controller.link({ params: { id: connection._id }, body, session: { userId: owner } }, res);
    return res;
};

test('two syncs at the same time store each bank transaction once', async () => {
    const { owner, connection } = await world();
    const account = await Account.create({ owner, name: 'Checking', simplefinConnection: connection._id, simplefinAccountId: 'X' });
    bank.delayMs = 30;

    const [a, b] = await Promise.all([syncConnection(connection), syncConnection(connection)]);

    assert.equal(await Transaction.countDocuments({ owner, account: account._id }), 2);
    assert.equal(bank.calls, 1);
    assert.equal(a.created, 2);
    assert.deepEqual(b, a);
});

test('an account sync during a connection sync is refused, and the lock is released afterwards', async () => {
    const { owner, connection } = await world();
    const account = await Account.create({ owner, name: 'Checking', simplefinConnection: connection._id, simplefinAccountId: 'X' });
    bank.delayMs = 30;

    const [full, single] = await Promise.all([syncConnection(connection), syncAccount(connection, account)]);
    assert.equal(full.created, 2);
    assert.equal(single.alreadyRunning, true);
    assert.equal(single.created, 0);
    assert.equal(await Transaction.countDocuments({ owner }), 2);

    bank.accounts[0].transactions.push({ id: 't3', posted: 1759200000, amount: '-1.00', payee: 'Snack' });
    const again = await syncConnection(connection);
    assert.equal(again.created, 1);
    assert.equal(await Transaction.countDocuments({ owner }), 3);
});

test('a failed sync releases the lock', async () => {
    const { owner, connection } = await world();
    await Account.create({ owner, name: 'Checking', simplefinConnection: connection._id, simplefinAccountId: 'X' });
    bank.fail = true;
    await assert.rejects(() => syncConnection(connection), /bridge down/);
    bank.fail = false;
    const result = await syncConnection(connection);
    assert.equal(result.alreadyRunning, undefined);
    assert.equal(result.created, 2);
});

test('the database refuses a second row with the same syncKey', async () => {
    const { owner } = await world();
    const account = await Account.create({ owner, name: 'Checking' });
    const row = { owner, account: account._id, date: new Date(), amountCents: -500, syncKey: 'simplefin:a:t1' };
    await Transaction.create(row);
    await assert.rejects(() => Transaction.create(row), (err) => err.code === 11000);
    // Rows without a syncKey (manual entries, CSV and OFX imports) are never affected.
    await Transaction.create({ ...row, syncKey: null });
    await Transaction.create({ ...row, syncKey: null });
});

test('linking a bank account to a second local account is refused', async () => {
    const { owner, connection } = await world();
    const [a, b] = await Account.create([{ owner, name: 'Checking' }, { owner, name: 'Old checking' }]);

    assert.equal((await link(owner, connection, { simplefinAccountId: 'X', accountId: a._id })).statusCode, 200);
    const second = await link(owner, connection, { simplefinAccountId: 'X', accountId: b._id });
    assert.equal(second.statusCode, 409);
    assert.match(second.body.error, /already linked to "Checking"/);
    assert.equal((await Account.findById(b._id)).simplefinAccountId, null);

    const fresh = await link(owner, connection, { simplefinAccountId: 'X', newAccount: { name: 'Another' } });
    assert.equal(fresh.statusCode, 409);
    assert.equal(await Account.countDocuments({ owner, name: 'Another' }), 0);
});

test('linking the same pair again is allowed, re-pointing a linked account is not', async () => {
    const { owner, connection } = await world();
    const a = await Account.create({ owner, name: 'Checking' });

    assert.equal((await link(owner, connection, { simplefinAccountId: 'X', accountId: a._id })).statusCode, 200);
    assert.equal((await link(owner, connection, { simplefinAccountId: 'X', accountId: a._id })).statusCode, 200);
    const repoint = await link(owner, connection, { simplefinAccountId: 'Y', accountId: a._id });
    assert.equal(repoint.statusCode, 409);
    assert.match(repoint.body.error, /Unlink it first/);
    assert.equal((await Account.findById(a._id)).simplefinAccountId, 'X');
});

test('a remote id the connection does not have is refused', async () => {
    const { owner, connection } = await world();
    const a = await Account.create({ owner, name: 'Checking' });
    const res = await link(owner, connection, { simplefinAccountId: 'nope', accountId: a._id });
    assert.equal(res.statusCode, 400);
    assert.equal((await Account.findById(a._id)).simplefinAccountId, null);
});

test('the database refuses two accounts linked to the same bank account', async () => {
    const { owner, connection } = await world();
    const [a, b] = await Account.create([{ owner, name: 'A' }, { owner, name: 'B' }]);
    await Account.updateOne({ _id: a._id }, { simplefinConnection: connection._id, simplefinAccountId: 'X' });
    await assert.rejects(
        () => Account.updateOne({ _id: b._id }, { simplefinConnection: connection._id, simplefinAccountId: 'X' }),
        (err) => err.code === 11000
    );
    // Unlinked accounts all share null and must not collide.
    await Account.create({ owner, name: 'C' });
    await Account.create({ owner, name: 'D' });
});

test('a synced row converted to a transfer is not imported again', async () => {
    const { owner, connection } = await world();
    const account = await Account.create({ owner, name: 'Checking', simplefinConnection: connection._id, simplefinAccountId: 'X' });
    const card = await Account.create({ owner, name: 'Credit card' });
    await syncConnection(connection);
    const row = await Transaction.findOne({ owner, account: account._id, amountCents: -500 });
    await Transaction.updateOne({ _id: row._id }, { cleared: 'pending' });

    const res = fakeRes();
    await require('../controllers/transactionsController').convertToTransfer({ params: { id: String(row._id) }, body: { toAccount: String(card._id) }, session: { userId: String(owner) } }, res);
    assert.equal(res.statusCode, 201);

    assert.equal((await syncConnection(connection)).created, 0);
    const kept = await Transaction.findById(row._id);
    assert.equal(kept.importedId, row.importedId);
    assert.equal(kept.syncKey, row.syncKey);
    assert.equal(kept.cleared, 'pending');
    assert.equal(String(kept.transferAccount), String(card._id));
    const other = await Transaction.findOne({ owner, account: card._id });
    assert.equal(other.amountCents, 500);
    assert.equal(String(other.transferId), String(kept.transferId));
});
