const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

process.env.sessionSecret = process.env.sessionSecret || 'test-session-secret';

const Account = require('../models/account');
const Schedule = require('../models/schedule');
const Transaction = require('../models/transaction');
const controller = require('../controllers/schedulesController');
const { runDueSchedules } = require('../services/schedules/scheduler');
const { fakeRes } = require('./helpers');
const db = require('./dbHelpers');

// A schedule's "every N units" used to accept anything above zero: 1e9 days, "Infinity" or 1.5 weeks. Out-of-range
// dates became Invalid Date (the auto-enter job then failed on that schedule at every run) and fractions were cut by
// the Date setters, so the schedule was not what the form showed.

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(db.reset);

const body = (frequency, extra = {}) => ({
    name: 'Rent', amountCents: -1000, nextDate: '2030-03-01', frequency, ...extra
});

async function world() {
    const owner = db.newOwner();
    const account = await Account.create({ owner, name: 'Checking' });
    return { owner, account };
}

const create = async (owner, account, frequency) => {
    const res = fakeRes();
    await controller.create({ body: body(frequency, { account: String(account._id) }), session: { userId: owner } }, res);
    return res;
};

const BAD = [0.5, 1.5, 1e9, 1e21, 'Infinity', 'abc', -3, 0, 3651];

for (const interval of BAD) {
    test(`creating a schedule with interval ${JSON.stringify(interval)} is refused`, async () => {
        const { owner, account } = await world();
        const res = await create(owner, account, { kind: 'interval', unit: 'days', interval });
        assert.equal(res.statusCode, 400, JSON.stringify(res.body));
        assert.match(res.body.error, /interval/);
        assert.equal(await Schedule.countDocuments({}), 0);
    });
}

test('updating a schedule to a bad interval is refused and leaves the old one', async () => {
    const { owner, account } = await world();
    const made = await create(owner, account, { kind: 'interval', unit: 'weeks', interval: 2 });
    assert.equal(made.statusCode, 201, JSON.stringify(made.body));

    for (const interval of [1.5, 1e9, 'Infinity']) {
        const res = fakeRes();
        await controller.update({ params: { id: String(made.body.id) }, body: { frequency: { kind: 'interval', unit: 'weeks', interval } }, session: { userId: owner } }, res);
        assert.equal(res.statusCode, 400, `${interval}: ${JSON.stringify(res.body)}`);
    }
    assert.equal((await Schedule.findById(made.body.id)).frequency.interval, 2);
});

test('each unit has its own limit, and the limits themselves are allowed', async () => {
    const { owner, account } = await world();
    const ok = async (unit, interval) => (await create(owner, account, { kind: 'interval', unit, interval })).statusCode;
    assert.equal(await ok('days', 3650), 201);
    assert.equal(await ok('weeks', 520), 201);
    assert.equal(await ok('months', 120), 201);
    assert.equal(await ok('years', 100), 201);
    assert.equal(await ok('years', 101), 400);
    assert.equal(await ok('months', 121), 400);
});

test('an interval sent as a numeric string is stored as a number', async () => {
    const { owner, account } = await world();
    const res = await create(owner, account, { kind: 'interval', unit: 'days', interval: '14' });
    assert.equal(res.statusCode, 201);
    assert.equal((await Schedule.findById(res.body.id)).frequency.interval, 14);
});

test('the schema refuses a fractional or oversized interval even if the API check is bypassed', async () => {
    const { owner, account } = await world();
    const make = (interval) => Schedule.create({ owner, name: 'S', account: account._id, amountCents: -1, frequency: { kind: 'interval', unit: 'days', interval }, nextDate: new Date('2030-03-01T00:00:00.000Z') });
    await assert.rejects(make(1.5), /whole number/);
    await assert.rejects(make(1e9));
    await make(7);
});

test('an auto-enter schedule whose stored interval has no valid next date is switched off once, not retried forever', async () => {
    const { owner, account } = await world();
    // Stored before the limit existed: written around the schema, as an old database would hold it.
    const { insertedId } = await Schedule.collection.insertOne({
        owner, name: 'Broken', account: account._id, amountCents: -1000, autoEnter: true, active: true,
        frequency: { kind: 'interval', unit: 'days', interval: 1e9 }, nextDate: new Date('2020-01-01T00:00:00.000Z'),
        reminderDaysBefore: 3, occurrenceOverrides: [], splits: [], tags: []
    });

    await runDueSchedules();
    const after = await Schedule.findById(insertedId);
    assert.equal(after.active, false, 'switched off');
    assert.equal(Number.isNaN(new Date(after.nextDate).getTime()), false, 'nextDate is still a real date');
    assert.equal(await Transaction.countDocuments({ schedule: insertedId }), 1, 'the first occurrence was posted');

    await runDueSchedules();
    assert.equal(await Transaction.countDocuments({ schedule: insertedId }), 1, 'a later run does nothing');
});
