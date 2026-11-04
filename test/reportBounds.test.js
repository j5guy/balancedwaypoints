const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const Account = require('../models/account');
const Transaction = require('../models/transaction');
const netWorth = require('../services/reports/netWorth');
const controller = require('../controllers/reportsController');
const { fakeRes } = require('./helpers');
const db = require('./dbHelpers');

// The report endpoints are open to a session and to the read-only report key, so a query value must not be able to
// turn one request into thousands of scans, and the one-pass net worth must match the month-by-month version it
// replaced.

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(db.reset);

// The implementation this replaced, kept as the reference: one full scan per month.
async function netWorthOneScanPerMonth({ months, ownerId }) {
    const accounts = await Account.find({ owner: ownerId }).exec();
    const startingTotal = accounts.reduce((sum, a) => sum + a.startingBalanceCents, 0);
    const ownerObjectId = new mongoose.Types.ObjectId(ownerId);
    const now = new Date();
    const points = [];
    for (let i = months - 1; i >= 0; i--) {
        const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i + 1, 1));
        const [agg] = await Transaction.aggregate([
            { $match: { owner: ownerObjectId, date: { $lt: end } } },
            { $group: { _id: null, total: { $sum: '$amountCents' } } }
        ]);
        const monthLabel = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)).toISOString().slice(0, 7);
        points.push({ month: monthLabel, netWorthCents: startingTotal + (agg ? agg.total : 0) });
    }
    return points;
}

const call = async (fn, owner, query) => {
    const res = fakeRes();
    await fn({ query, authUserId: String(owner) }, res);
    return res;
};

async function seed(owner) {
    const account = new mongoose.Types.ObjectId();
    await Account.collection.insertMany([
        { _id: account, owner, name: 'Checking', type: 'checking', startingBalanceCents: 100000 },
        { _id: new mongoose.Types.ObjectId(), owner, name: 'Card', type: 'credit', startingBalanceCents: -25000 }
    ]);
    const now = new Date();
    const at = (monthsAgo, day = 15, ms = 0) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsAgo, day, 0, 0, 0, ms));
    const dates = [
        at(60), at(40, 1), at(13, 31), at(12, 1), at(11, 1, 0), at(11, 1, -1), // month edges, and one far back
        at(6), at(6, 28), at(3), at(2, 1), at(1, 30), at(0, 1), at(0, 10),
        at(-1, 1), at(-3) // future-dated: after this month, never counted
    ];
    await Transaction.collection.insertMany(dates.map((date, i) => ({
        _id: new mongoose.Types.ObjectId(), owner, account, date, amountCents: (i % 2 ? -1 : 1) * (1000 + i * 37)
    })));
}

test('the one-pass net worth gives the same rows as one scan per month', async () => {
    const owner = db.newOwner();
    const other = db.newOwner();
    await seed(owner);
    await seed(other); // someone else's rows must not leak in

    for (const months of [1, 3, 12, 24, 61, 120]) {
        const expected = await netWorthOneScanPerMonth({ months, ownerId: String(owner) });
        const actual = await netWorth({ months, ownerId: String(owner) });
        assert.deepEqual(actual, expected, `months=${months}`);
        assert.equal(actual.length, months);
    }
});

test('net worth with no transactions is the starting balances in every month', async () => {
    const owner = db.newOwner();
    await Account.collection.insertOne({ _id: new mongoose.Types.ObjectId(), owner, name: 'A', type: 'checking', startingBalanceCents: 4200 });
    const rows = await netWorth({ months: 12, ownerId: String(owner) });
    assert.equal(rows.length, 12);
    assert.ok(rows.every((r) => r.netWorthCents === 4200));
});

test('net worth runs two queries however many months are asked for', async (t) => {
    const owner = db.newOwner();
    await seed(owner);
    let calls = 0;
    const original = Transaction.aggregate;
    t.after(() => { Transaction.aggregate = original; });
    Transaction.aggregate = function (...args) { calls++; return original.apply(this, args); };
    await netWorth({ months: 120, ownerId: String(owner) });
    assert.equal(calls, 2);
});

test('months outside 1 to 120, or not a whole number, is a 400 and runs no query', async (t) => {
    const owner = db.newOwner();
    let calls = 0;
    const original = Transaction.aggregate;
    t.after(() => { Transaction.aggregate = original; });
    Transaction.aggregate = function (...args) { calls++; return original.apply(this, args); };

    for (const months of ['100000', '121', '0', '-3', 'abc', '1.5', '1e3', ['1', '2'], '99999999999999999999']) {
        const res = await call(controller.netWorthReport, owner, { months });
        assert.equal(res.statusCode, 400, `months=${JSON.stringify(months)}`);
        assert.match(res.body.error, /months/);
    }
    assert.equal(calls, 0);
});

test('months 1, 120 and no value are accepted, and no value means 12', async () => {
    const owner = db.newOwner();
    for (const [query, length] of [[{}, 12], [{ months: '' }, 12], [{ months: '1' }, 1], [{ months: '120' }, 120]]) {
        const res = await call(controller.netWorthReport, owner, query);
        assert.equal(res.statusCode, 200);
        assert.equal(res.body.rows.length, length);
    }
});

test('forecast amounts outside 1 to 1000 are a 400', async () => {
    const owner = db.newOwner();
    const account = String(new mongoose.Types.ObjectId());
    for (const query of [{ pastAmount: '5000' }, { pastAmount: '0' }, { pastAmount: 'abc' }, { futureAmount: '1001' }, { futureAmount: '-1' }, { futureAmount: '2.5' }]) {
        const res = await call(controller.forecastReport, owner, { account, ...query });
        assert.equal(res.statusCode, 400, JSON.stringify(query));
    }
});

test('a from or to that is not a date is a 400 on every report that takes one', async () => {
    const owner = db.newOwner();
    for (const fn of [controller.spending, controller.incomeExpense, controller.summaryReport]) {
        for (const query of [{ from: 'not-a-date' }, { to: 'nope' }, { from: ['2026-01-01', '2026-02-01'] }]) {
            const res = await call(fn, owner, query);
            assert.equal(res.statusCode, 400, JSON.stringify(query));
        }
    }
});

test('valid dates and no dates still work', async () => {
    const owner = db.newOwner();
    for (const query of [{}, { from: '2026-01-01', to: '2026-12-31' }, { from: '2026-01-01T00:00:00.000Z' }]) {
        assert.equal((await call(controller.spending, owner, query)).statusCode, 200);
        assert.equal((await call(controller.incomeExpense, owner, query)).statusCode, 200);
        assert.equal((await call(controller.summaryReport, owner, query)).statusCode, 200);
    }
});
