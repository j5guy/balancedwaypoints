const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

process.env.sessionSecret = process.env.sessionSecret || 'test-session-secret';

const Account = require('../models/account');
const Schedule = require('../models/schedule');
const controller = require('../controllers/schedulesController');
const nextOccurrence = require('../services/schedules/nextOccurrence');
const { reconcile } = require('../services/schedules/occurrenceOverrides');
const { fakeRes } = require('./helpers');
const db = require('./dbHelpers');

const { advanceOccurrences, MAX_OCCURRENCE_COUNT } = nextOccurrence;

// "This and the next N occurrences" used to accept any count above zero. Infinity, 1e9 or 2.5 passed, and the range
// calculation then stepped the calendar that many times, freezing the process. The count is now a whole number from 1 to
// the cap, and the stepping itself is bounded so a bad stored value can't hang a later read.

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(db.reset);

const monthly = { kind: 'interval', unit: 'months', interval: 1 };
const start = new Date('2026-01-01T00:00:00.000Z');

async function world() {
    const owner = db.newOwner();
    const account = await Account.create({ owner, name: 'Checking' });
    const schedule = await Schedule.create({ owner, name: 'Rent', account: account._id, amountCents: -1000, frequency: monthly, nextDate: start, autoEnter: false });
    return { owner, schedule };
}

const setOverride = async (owner, schedule, body) => {
    const res = fakeRes();
    await controller.setOccurrenceOverride({ params: { id: String(schedule._id) }, body: { occurrenceDate: start.toISOString(), skip: true, ...body }, session: { userId: owner } }, res);
    return res;
};

test('a count that is not a whole number from 1 to the cap is refused', async () => {
    const { owner, schedule } = await world();
    for (const count of [0, -3, 1.5, 2.5, 1e9, '1e12', Infinity, 'Infinity', 'abc', null, MAX_OCCURRENCE_COUNT + 1]) {
        const res = await setOverride(owner, schedule, { scope: 'count', count });
        assert.equal(res.statusCode, 400, `count ${String(count)} should be refused`);
        assert.match(res.body.error, /count/);
    }
    assert.equal((await Schedule.findById(schedule._id)).occurrenceOverrides.length, 0, 'nothing was saved');
});

test('a sensible count is accepted, including the cap and a number sent as text', async () => {
    const { owner, schedule } = await world();
    for (const count of [1, 3, '5', MAX_OCCURRENCE_COUNT]) {
        const res = await setOverride(owner, schedule, { scope: 'count', count });
        assert.equal(res.statusCode, 200, `count ${String(count)} should be accepted`);
    }
});

test('advanceOccurrences steps whole occurrences and is bounded', () => {
    const t0 = Date.now();

    assert.equal(advanceOccurrences(start, monthly, 0).toISOString(), '2026-01-01T00:00:00.000Z');
    assert.equal(advanceOccurrences(start, monthly, 3).toISOString(), '2026-04-01T00:00:00.000Z');
    assert.equal(advanceOccurrences(start, monthly, 2.5).toISOString(), '2026-03-01T00:00:00.000Z', 'a fraction is cut down to whole steps');
    assert.equal(advanceOccurrences(start, monthly, -4).toISOString(), '2026-01-01T00:00:00.000Z');
    assert.equal(advanceOccurrences(start, monthly, NaN).toISOString(), '2026-01-01T00:00:00.000Z');
    const capped = advanceOccurrences(start, monthly, MAX_OCCURRENCE_COUNT).toISOString();
    for (const huge of [Infinity, 1e9, 1e12]) assert.equal(advanceOccurrences(start, monthly, huge).toISOString(), capped);

    assert.ok(Date.now() - t0 < 2000, 'finished quickly');
});

test('a bad count that is already stored can not hang an override calculation', () => {
    const stored = [{ occurrenceDate: start, occurrenceCount: 1e12, skip: true }];
    const t0 = Date.now();

    const result = reconcile(stored, { occurrenceDate: new Date('2026-03-01T00:00:00.000Z'), occurrenceCount: 2, skip: false }, monthly);

    assert.ok(Array.isArray(result));
    assert.ok(Date.now() - t0 < 2000, 'finished quickly');
});

test('the schedule model refuses a stored count that is not a whole number in range', async () => {
    const { owner, schedule } = await world();
    for (const occurrenceCount of [0, 1.5, 1e9, Infinity]) {
        const doc = await Schedule.findById(schedule._id);
        doc.occurrenceOverrides = [{ occurrenceDate: start, occurrenceCount, skip: true }];
        await assert.rejects(() => doc.validate(), /occurrenceCount/, `occurrenceCount ${occurrenceCount}`);
    }
    const ok = await Schedule.findById(schedule._id);
    ok.occurrenceOverrides = [{ occurrenceDate: start, occurrenceCount: null, skip: true }, { occurrenceDate: start, occurrenceCount: 12, skip: true }];
    await ok.validate();
    assert.ok(owner);
});
