const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

process.env.sessionSecret = process.env.sessionSecret || 'test-session-secret';

const Account = require('../models/account');
const Schedule = require('../models/schedule');
const Tag = require('../models/tag');
const Transaction = require('../models/transaction');
const payeesDb = require('../services/database/payees');
const tagsDb = require('../services/database/tags');
const payeesController = require('../controllers/payeesController');
const { runDueSchedules } = require('../services/schedules/scheduler');
const { fakeRes } = require('./helpers');
const db = require('./dbHelpers');

// Payees and tags used by a schedule: deleting them used to leave the schedule pointing at nothing, and auto-enter kept
// writing the deleted ids onto every new transaction.

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(db.reset);

const monthly = { kind: 'interval', unit: 'months', interval: 1 };
const PAST = new Date('2020-01-01T00:00:00.000Z');
const LATER = new Date('2030-01-01T00:00:00.000Z');

async function world() {
    const owner = db.newOwner();
    const account = await Account.create({ owner, name: 'Checking' });
    const payee = await payeesDb.create({ owner, name: 'Landlord' });
    const tag = await Tag.create({ owner, name: 'home' });
    return { owner, account, payee, tag };
}

const mk = (owner, account, extra) => Schedule.create({
    owner, name: 'Rent', account: account._id, amountCents: -1000, frequency: monthly, nextDate: LATER, ...extra
});

test('a payee used only by a schedule cannot be deleted', async () => {
    const { owner, account, payee } = await world();
    await mk(owner, account, { payee: payee._id });

    assert.equal(await payeesDb.remove(payee._id, owner), null);
    assert.ok(await payeesDb.findById(payee._id, owner));

    const res = fakeRes();
    await payeesController.remove({ params: { id: String(payee._id) }, session: { userId: owner }, query: {} }, res);
    assert.equal(res.statusCode, 409);
    assert.match(res.body.error, /schedules/);
});

test('a payee set only on one occurrence of a schedule cannot be deleted either', async () => {
    const { owner, account, payee } = await world();
    const other = await payeesDb.create({ owner, name: 'Other' });
    await mk(owner, account, {
        payee: other._id,
        occurrenceOverrides: [{ occurrenceDate: LATER, occurrenceCount: 1, amountCents: -2000, payee: payee._id }]
    });

    assert.equal(await payeesDb.remove(payee._id, owner), null);
});

test('a payee nothing uses can still be deleted', async () => {
    const { owner, payee } = await world();
    assert.ok(await payeesDb.remove(payee._id, owner));
    assert.equal(await payeesDb.findById(payee._id, owner), null);
});

test('a payee used only by another owner\'s schedule does not block deletion', async () => {
    const { owner, payee } = await world();
    const stranger = db.newOwner();
    const theirs = await Account.create({ owner: stranger, name: 'Theirs' });
    await mk(stranger, theirs, { payee: payee._id });

    assert.ok(await payeesDb.remove(payee._id, owner));
});

test('deleting a tag removes it from schedules and their occurrence edits', async () => {
    const { owner, account, payee, tag } = await world();
    const keep = await Tag.create({ owner, name: 'keep' });
    const s = await mk(owner, account, {
        tags: [tag._id, keep._id],
        occurrenceOverrides: [{ occurrenceDate: LATER, occurrenceCount: 1, amountCents: -2000, payee: payee._id, tags: [tag._id, keep._id] }]
    });

    assert.ok(await tagsDb.remove(tag._id, owner));

    const saved = await Schedule.findById(s._id).lean();
    assert.deepEqual(saved.tags.map(String), [String(keep._id)]);
    assert.deepEqual(saved.occurrenceOverrides[0].tags.map(String), [String(keep._id)]);
});

test('after a tag is deleted, auto-enter posts without it', async () => {
    const { owner, account, tag } = await world();
    await mk(owner, account, { tags: [tag._id], autoEnter: true, nextDate: PAST, endDate: new Date('2020-01-15T00:00:00.000Z') });

    await tagsDb.remove(tag._id, owner);
    await runDueSchedules();

    const [txn] = await Transaction.find({ owner }).lean();
    assert.ok(txn, 'it posted');
    assert.deepEqual(txn.tags, []);
});

test('the scheduler drops a payee and tag that were already deleted, and still posts', async () => {
    const { owner, account, payee, tag } = await world();
    const keep = await Tag.create({ owner, name: 'keep' });
    // Dangling ids as an older version left them: deleted around the schedule.
    await mk(owner, account, { payee: payee._id, tags: [tag._id, keep._id], autoEnter: true, nextDate: PAST, endDate: new Date('2020-01-15T00:00:00.000Z') });
    await mongoose.connection.collection('payees').deleteOne({ _id: payee._id });
    await mongoose.connection.collection('tags').deleteOne({ _id: tag._id });

    await runDueSchedules();

    const [txn] = await Transaction.find({ owner }).lean();
    assert.ok(txn, 'it posted');
    assert.equal(txn.payee, null);
    assert.deepEqual(txn.tags.map(String), [String(keep._id)]);
});

test('the scheduler keeps a payee and tags that still exist', async () => {
    const { owner, account, payee, tag } = await world();
    await mk(owner, account, { payee: payee._id, tags: [tag._id], autoEnter: true, nextDate: PAST, endDate: new Date('2020-01-15T00:00:00.000Z') });

    await runDueSchedules();

    const [txn] = await Transaction.find({ owner }).lean();
    assert.equal(String(txn.payee), String(payee._id));
    assert.deepEqual(txn.tags.map(String), [String(tag._id)]);
});
