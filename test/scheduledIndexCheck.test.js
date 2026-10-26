const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Transaction = require('../models/transaction');
const startupIssues = require('../services/health/startupIssues');
const { checkScheduledTransactionIndex, KEY } = require('../services/health/scheduledIndexCheck');
const db = require('./dbHelpers');

// An install that already holds duplicate scheduled rows can't build the unique occurrence index. The check must
// notice, say how many, tell admins what to run, and clear the notice once the duplicates are gone.

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(async () => {
    await db.reset();
    startupIssues.clear(KEY);
    // Start each test without the unique index, like a database from before it existed.
    await Transaction.collection.dropIndex('schedule_1_scheduleOccurrenceDate_1_account_1').catch(() => {});
});

const row = (owner, schedule, account, day, extra = {}) => ({
    owner, account, schedule, scheduleOccurrenceDate: new Date(`2026-03-${day}T00:00:00.000Z`),
    date: new Date(`2026-03-${day}T00:00:00.000Z`), amountCents: -1000, cleared: 'cleared', ...extra
});

test('with no duplicates the index builds and no issue is raised', async () => {
    const owner = db.newOwner();
    const [schedule, account] = [new mongoose.Types.ObjectId(), new mongoose.Types.ObjectId()];
    await Transaction.create([row(owner, schedule, account, '01'), row(owner, schedule, account, '02')]);

    assert.equal(await checkScheduledTransactionIndex(), null);
    assert.deepEqual(startupIssues.list(), []);
});

test('duplicates stop the index; the issue names the count and the script to run', async () => {
    const owner = db.newOwner();
    const [schedule, account] = [new mongoose.Types.ObjectId(), new mongoose.Types.ObjectId()];
    await Transaction.create([
        row(owner, schedule, account, '01'), row(owner, schedule, account, '01'),   // one duplicated occurrence
        row(owner, schedule, account, '02'), row(owner, schedule, account, '02'), row(owner, schedule, account, '02')
    ]);

    const message = await checkScheduledTransactionIndex();

    assert.match(message, /2 occurrences/);
    assert.match(message, /dedupeScheduledTransactions\.js/);
    assert.match(message, /--apply/);
    assert.deepEqual(startupIssues.list().map((i) => i.key), [KEY]);
});

test('once the duplicates are removed the next check builds the index and clears the issue', async () => {
    const owner = db.newOwner();
    const [schedule, account] = [new mongoose.Types.ObjectId(), new mongoose.Types.ObjectId()];
    const [keep, extra] = await Transaction.create([row(owner, schedule, account, '01'), row(owner, schedule, account, '01')]);
    assert.ok(await checkScheduledTransactionIndex());

    await Transaction.deleteOne({ _id: extra._id });

    assert.equal(await checkScheduledTransactionIndex(), null);
    assert.deepEqual(startupIssues.list(), []);
    await assert.rejects(Transaction.create(row(owner, schedule, account, '01')), (err) => err.code === 11000);
    assert.ok(await Transaction.findById(keep._id));
});

test('the same occurrence on two different accounts (a transfer) is not a duplicate', async () => {
    const owner = db.newOwner();
    const schedule = new mongoose.Types.ObjectId();
    await Transaction.create([
        row(owner, schedule, new mongoose.Types.ObjectId(), '01'),
        row(owner, schedule, new mongoose.Types.ObjectId(), '01')
    ]);

    assert.equal(await checkScheduledTransactionIndex(), null);
});
