// A monthly or yearly schedule keeps the day it was set up on through shorter months.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

process.env.sessionSecret = process.env.sessionSecret || 'test-session-secret';

const Account = require('../models/account');
const Schedule = require('../models/schedule');
const schedules = require('../services/database/schedules');
const nextOccurrence = require('../services/schedules/nextOccurrence');
const controller = require('../controllers/schedulesController');
const { fakeRes } = require('./helpers');
const db = require('./dbHelpers');

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(db.reset);

const day = (value) => new Date(`${value}T00:00:00.000Z`);
const iso = (date) => date.toISOString().slice(0, 10);

function steps(start, frequency, count) {
    const out = [];
    let date = day(start);
    for (let i = 0; i < count; i++) {
        date = nextOccurrence(date, frequency);
        out.push(iso(date));
    }
    return out;
}

const monthly = (anchorDay, interval = 1) => ({ kind: 'interval', unit: 'months', interval, anchorDay });

test('month-end days clamp in short months and come back', () => {
    assert.deepEqual(steps('2027-01-31', monthly(31), 3), ['2027-02-28', '2027-03-31', '2027-04-30']);
    assert.deepEqual(steps('2027-01-30', monthly(30), 3), ['2027-02-28', '2027-03-30', '2027-04-30']);
    assert.deepEqual(steps('2027-03-31', monthly(31), 3), ['2027-04-30', '2027-05-31', '2027-06-30']);
    assert.deepEqual(steps('2026-12-31', monthly(31, 2), 3), ['2027-02-28', '2027-04-30', '2027-06-30']);
    assert.deepEqual(steps('2028-02-29', { kind: 'interval', unit: 'years', interval: 1, anchorDay: 29 }, 4),
        ['2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29']);
});

test('a next date moved away from the anchor keeps its own day', () => {
    assert.deepEqual(steps('2027-01-15', monthly(31), 2), ['2027-02-15', '2027-03-15']);
});

test('saving the clamped date keeps the anchor; a new date replaces it', async () => {
    const owner = String(db.newOwner());
    const account = await Account.create({ owner, name: 'Checking' });
    const frequency = { kind: 'interval', unit: 'months', interval: 1 };
    const { _id } = await schedules.create({ owner, account: account._id, name: 'Rent', amountCents: -100000, frequency, nextDate: day('2027-01-31') });
    assert.equal((await Schedule.findById(_id)).frequency.anchorDay, 31);

    const save = async (nextDate) => {
        const res = fakeRes();
        await controller.update({ params: { id: String(_id) }, body: { frequency, nextDate }, session: { userId: owner } }, res);
        assert.equal(res.statusCode, 200);
        return (await Schedule.findById(_id)).frequency.anchorDay;
    };

    await Schedule.updateOne({ _id }, { nextDate: day('2027-02-28') }); // the scheduler posted January
    assert.equal(await save('2027-02-28'), 31);
    assert.equal(await save('2027-03-15'), 15);
});

test('older schedules get an anchor at start-up, except where it would orphan an edit', async () => {
    const owner = db.newOwner();
    const account = await Account.create({ owner, name: 'Checking' });
    const make = (nextDate, occurrenceOverrides = []) => Schedule.create({
        owner, account: account._id, name: 'Old', amountCents: -100, nextDate: day(nextDate), occurrenceOverrides,
        frequency: { kind: 'interval', unit: 'months', interval: 1 }
    });
    const plain = await make('2027-01-31', [{ occurrenceDate: day('2026-12-31'), occurrenceCount: 1, skip: true }]);
    const edited = await make('2027-01-31', [{ occurrenceDate: day('2027-03-03'), occurrenceCount: 1, skip: true }]);

    assert.equal(await schedules.backfillAnchorDays(), 1);
    assert.equal((await Schedule.findById(plain._id)).frequency.anchorDay, 31);
    assert.equal((await Schedule.findById(edited._id)).frequency.anchorDay, null);
});
