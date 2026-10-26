const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const Account = require('../models/account');
const Schedule = require('../models/schedule');
const Transaction = require('../models/transaction');
const transactionsDb = require('../services/database/transactions');
const { runDueSchedules } = require('../services/schedules/scheduler');
const db = require('./dbHelpers');

// The auto-enter job against a real database: catch-up, skips, the unique-occurrence backstop and transfer
// pairs. Schedules start three months back on the 1st, so each run posts four occurrences (the 1st of the
// current month is never in the future).

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(db.reset);

const firstOfMonth = (monthsBack) => {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsBack, 1));
};
const monthly = { kind: 'interval', unit: 'months', interval: 1 };

async function world() {
    const owner = db.newOwner();
    const [checking, savings] = await Account.create([
        { owner, name: 'Checking' }, { owner, name: 'Savings' }
    ]);
    return { owner, checking, savings };
}

const makeSchedule = (owner, account, extra = {}) => Schedule.create({
    owner, name: 'Rent', account: account._id, amountCents: -1000, frequency: monthly,
    nextDate: firstOfMonth(3), autoEnter: true, ...extra
});

test('two runs at the same time post each occurrence exactly once', async () => {
    const { owner, checking } = await world();
    const schedule = await makeSchedule(owner, checking);

    await Promise.all([runDueSchedules(), runDueSchedules()]);

    const rows = await Transaction.find({ schedule: schedule._id });
    assert.equal(rows.length, 4);
    assert.equal(new Set(rows.map((r) => r.scheduleOccurrenceDate.getTime())).size, 4);
    const reloaded = await Schedule.findById(schedule._id);
    assert.equal(reloaded.nextDate.getTime(), firstOfMonth(-1).getTime());
});

test('running again later posts nothing new', async () => {
    const { owner, checking } = await world();
    const schedule = await makeSchedule(owner, checking);

    await runDueSchedules();
    await runDueSchedules();

    assert.equal(await Transaction.countDocuments({ schedule: schedule._id }), 4);
});

test('an occurrence already posted by hand is not posted again', async () => {
    const { owner, checking } = await world();
    const schedule = await makeSchedule(owner, checking);
    await Transaction.create({
        owner, account: checking._id, date: firstOfMonth(3), amountCents: -1000, cleared: 'cleared',
        schedule: schedule._id, scheduleOccurrenceDate: firstOfMonth(3)
    });

    await runDueSchedules();

    const rows = await Transaction.find({ schedule: schedule._id });
    assert.equal(rows.length, 4);
    assert.equal(new Set(rows.map((r) => r.scheduleOccurrenceDate.getTime())).size, 4);
});

test('a skipped occurrence is not posted, the rest are', async () => {
    const { owner, checking } = await world();
    const skipped = firstOfMonth(2);
    const schedule = await makeSchedule(owner, checking, {
        occurrenceOverrides: [{ occurrenceDate: skipped, occurrenceCount: 1, skip: true }]
    });

    await runDueSchedules();

    const rows = await Transaction.find({ schedule: schedule._id });
    assert.equal(rows.length, 3);
    assert.ok(!rows.some((r) => r.scheduleOccurrenceDate.getTime() === skipped.getTime()));
});

test('a transfer schedule posts one leg per account per occurrence, and no orphan legs', async () => {
    const { owner, checking, savings } = await world();
    const schedule = await makeSchedule(owner, checking, { transferAccount: savings._id, amountCents: 5000 });

    await Promise.all([runDueSchedules(), runDueSchedules()]);

    const rows = await Transaction.find({ schedule: schedule._id });
    assert.equal(rows.length, 8);
    const byTransfer = new Map();
    rows.forEach((r) => byTransfer.set(String(r.transferId), (byTransfer.get(String(r.transferId)) || 0) + 1));
    assert.equal(byTransfer.size, 4);
    assert.ok([...byTransfer.values()].every((n) => n === 2), 'every transferId has both legs');
    const perAccountAndDay = new Set(rows.map((r) => `${r.account}|${r.scheduleOccurrenceDate.getTime()}`));
    assert.equal(perAccountAndDay.size, 8);
    assert.equal(rows.filter((r) => r.amountCents < 0).length, 4);
});

test('two processes posting the same transfer occurrence leave one complete pair and no orphan', async () => {
    const { owner, checking, savings } = await world();
    const schedule = await makeSchedule(owner, checking, { transferAccount: savings._id });
    const post = () => transactionsDb.createTransfer({
        owner, fromAccount: checking._id, toAccount: savings._id, date: firstOfMonth(0), amountCents: 5000,
        schedule: schedule._id, scheduleOccurrenceDate: firstOfMonth(0)
    });

    const results = await Promise.allSettled([post(), post()]);

    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    const failure = results.find((r) => r.status === 'rejected');
    assert.equal(failure.reason.code, 11000);
    const rows = await Transaction.find({ schedule: schedule._id });
    assert.equal(rows.length, 2);
    assert.equal(new Set(rows.map((r) => String(r.transferId))).size, 1);
});
