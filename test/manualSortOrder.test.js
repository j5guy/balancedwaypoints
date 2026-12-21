const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const Account = require('../models/account');
const Transaction = require('../models/transaction');
const transactionsDb = require('../services/database/transactions');
const controller = require('../controllers/transactionsController');
const { fakeRes } = require('./helpers');
const { newestFirst } = require('../public/js/dragReorder');
const db = require('./dbHelpers');

// manualSortOrderFor() places a new or re-dated row in an account's hand-arrangeable register order. It now looks up
// the two neighbouring rows with indexed single-row queries instead of loading the whole account; these tests hold it
// to the original full-list answer, on a few thousand rows, ties and a shuffled order included.

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(db.reset);

const DAY = 24 * 60 * 60 * 1000;
const START = Date.UTC(2024, 0, 1);

// The previous implementation, kept here as the reference.
async function reference(accountId, ownerId, date, excludeId = null) {
    const query = { owner: ownerId, account: accountId };
    if (excludeId) query._id = { $ne: excludeId };
    const siblings = await Transaction.find(query).select('sortOrder date').sort({ sortOrder: -1, date: -1, createdAt: -1 }).lean();
    if (siblings.length === 0) return Date.now();
    const newTime = new Date(date).getTime();
    let insertAt = siblings.findIndex((s) => new Date(s.date).getTime() <= newTime);
    if (insertAt === -1) insertAt = siblings.length;
    const above = insertAt > 0 ? siblings[insertAt - 1] : null;
    const below = insertAt < siblings.length ? siblings[insertAt] : null;
    if (above && below) return (above.sortOrder + below.sortOrder) / 2;
    if (below) return below.sortOrder + 1;
    if (above) return above.sortOrder - 1;
    return Date.now();
}

// Small deterministic generator so a failure is reproducible.
const random = (seed) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };

async function fill(owner, count, { shuffled }) {
    const account = await Account.create({ owner, name: 'Checking' });
    const rand = random(7);
    const rows = [];
    for (let i = 0; i < count; i++) {
        const day = Math.floor(i / 5); // five rows share each date
        rows.push({
            owner, account: account._id, date: new Date(START + day * DAY), amountCents: -100, cleared: 'cleared',
            // Natural order: later date, higher sortOrder. Shuffled: as if rows were dragged around by hand.
            sortOrder: shuffled ? Math.floor(rand() * 1e9) : START + i * 1000
        });
    }
    await Transaction.insertMany(rows);
    return { account, lastDay: Math.floor((count - 1) / 5) };
}

const probes = (lastDay) => {
    const days = [-30, -1, 0, 1, 2, 17, Math.floor(lastDay / 2), lastDay - 1, lastDay, lastDay + 1, lastDay + 40];
    return days.flatMap((d) => [new Date(START + d * DAY), new Date(START + d * DAY + 12 * 3600 * 1000)]);
};

for (const shuffled of [false, true]) {
    test(`placement matches the full-list answer on 3000 rows (${shuffled ? 'hand-shuffled order' : 'natural order'})`, async () => {
        const owner = db.newOwner();
        const { account, lastDay } = await fill(owner, 3000, { shuffled });
        for (const date of probes(lastDay)) {
            assert.equal(await transactionsDb.manualSortOrderFor(account._id, owner, date), await reference(account._id, owner, date), `date ${date.toISOString()}`);
        }
        // Re-dating an existing row leaves that row out of the comparison.
        const rows = await Transaction.find({ owner, account: account._id }).limit(25).skip(1000).lean();
        for (const row of rows) {
            const date = new Date(START + 300 * DAY);
            assert.equal(await transactionsDb.manualSortOrderFor(account._id, owner, date, row._id), await reference(account._id, owner, date, row._id));
        }
    });
}

test('an empty account, and an account with one row, still get a sort order', async () => {
    const owner = db.newOwner();
    const account = await Account.create({ owner, name: 'Checking' });
    assert.ok(Number.isFinite(await transactionsDb.manualSortOrderFor(account._id, owner, new Date())));
    await Transaction.create({ owner, account: account._id, date: new Date(START), amountCents: -100, sortOrder: 5000 });
    for (const day of [-5, 0, 5]) {
        const date = new Date(START + day * DAY);
        assert.equal(await transactionsDb.manualSortOrderFor(account._id, owner, date), await reference(account._id, owner, date));
    }
});

test('it never loads the account\'s rows as a list', async (t) => {
    const owner = db.newOwner();
    const { account } = await fill(owner, 500, { shuffled: false });
    let finds = 0;
    const originalFind = Transaction.find;
    const originalFindOne = Transaction.findOne;
    let limited = 0;
    t.mock.method(Transaction, 'find', function (...args) { finds++; return originalFind.apply(this, args); });
    t.mock.method(Transaction, 'findOne', function (...args) { limited++; return originalFindOne.apply(this, args); });

    await transactionsDb.manualSortOrderFor(account._id, owner, new Date(START + 40 * DAY));

    assert.equal(finds, 0);
    assert.ok(limited >= 1 && limited <= 2);
});

test('saving a row with its date unchanged keeps its place, a new date moves it', async () => {
    const owner = db.newOwner();
    const { account } = await fill(owner, 50, { shuffled: false });
    const row = await Transaction.findOne({ owner, account: account._id }).sort({ sortOrder: 1 });
    await Transaction.updateOne({ _id: row._id }, { sortOrder: 1234 }); // dragged by hand

    // The register sends the stored date back, sometimes as a plain day, sometimes as a timestamp.
    await transactionsDb.update(row._id, { date: row.date.toISOString().slice(0, 10), notes: 'same day' }, owner);
    assert.equal((await Transaction.findById(row._id)).sortOrder, 1234);
    await transactionsDb.update(row._id, { date: new Date(row.date.getTime() + 3600 * 1000) }, owner);
    assert.equal((await Transaction.findById(row._id)).sortOrder, 1234);

    await transactionsDb.update(row._id, { date: new Date(START + 6 * DAY) }, owner);
    assert.notEqual((await Transaction.findById(row._id)).sortOrder, 1234);
});

const manualOrder = async (account) => (await Transaction.find({ account: account._id }).sort({ sortOrder: -1, date: -1, createdAt: -1 }).lean()).map((r) => String(r._id));

test('reordering only the newest rows leaves older history below them', async () => {
    const owner = db.newOwner();
    const { account } = await fill(owner, 20, { shuffled: false });
    const before = await manualOrder(account);
    const [a, b, c] = before;

    await transactionsDb.reorder([c, a, b], account._id, owner);

    assert.deepEqual(await manualOrder(account), [c, a, b, ...before.slice(3)]);
});

test('a drag made while sorted oldest first is saved newest on top', async () => {
    const owner = db.newOwner();
    const { account } = await fill(owner, 20, { shuffled: false });
    const before = await manualOrder(account);
    const [a, b, c] = before;

    // On screen, oldest on top, the three newest rows read c, b, a. Dragging a to the top of them gives a, c, b.
    await transactionsDb.reorder(newestFirst([a, c, b], 'oldest'), account._id, owner);

    assert.deepEqual(await manualOrder(account), [b, c, a, ...before.slice(3)]);
});

test('only an oldest-first drop is flipped', () => {
    const ids = ['a', 'b', 'c'];
    assert.deepEqual(newestFirst(ids, 'oldest'), ['c', 'b', 'a']);
    assert.deepEqual(newestFirst(ids, 'newest'), ids);
    assert.deepEqual(newestFirst(ids, 'manual'), ids);
    assert.deepEqual(ids, ['a', 'b', 'c']);
});

test('rows sharing a sort order still land in the dragged order', async () => {
    const owner = db.newOwner();
    const account = await Account.create({ owner, name: 'Checking' });
    const rows = await Transaction.insertMany([0, 1, 2].map((i) => ({ owner, account: account._id, date: new Date(START + i * DAY), amountCents: -100, sortOrder: 5000 })));
    const ids = rows.map((r) => String(r._id));

    await transactionsDb.reorder(ids, account._id, owner);

    assert.deepEqual(await manualOrder(account), ids);
});

test('an id from another account of the same owner is left alone', async () => {
    const owner = db.newOwner();
    const { account } = await fill(owner, 3, { shuffled: false });
    const other = await Account.create({ owner, name: 'Savings' });
    const elsewhere = await Transaction.create({ owner, account: other._id, date: new Date(START), amountCents: -100, sortOrder: 42 });

    await transactionsDb.reorder([String(elsewhere._id), ...await manualOrder(account)], account._id, owner);

    assert.equal((await Transaction.findById(elsewhere._id)).sortOrder, 42);
});

test('a reorder request with a malformed or oversized id list is refused', async () => {
    for (const ids of [['nope'], [{ $ne: null }], new Array(50001).fill('a'.repeat(24))]) {
        const res = fakeRes();
        await controller.reorder({ body: { ids, account: 'a'.repeat(24) }, session: {} }, res);
        assert.equal(res.statusCode, 400);
    }
});
