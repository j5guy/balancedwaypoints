// "Delete this and every occurrence after" saves a skip with no end. The next date must stop there and the schedule
// switch off, not walk on for 1,000 occurrences every time it is read.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Transaction = require('../models/transaction');
const { advanceNextDatePastPosted, projectSchedule, hasEnded } = require('../services/schedules/occurrenceProjection');

const day = (iso) => new Date(`${iso}T00:00:00.000Z`);
const monthly = { kind: 'interval', unit: 'months', interval: 1 };
const deletedFrom = (iso) => ({ occurrenceDate: day(iso), occurrenceCount: null, skip: true });

function schedule(extra = {}) {
    const s = {
        _id: 's1', frequency: monthly, nextDate: day('2027-01-01'), endDate: null, active: true, oneOff: false,
        amountCents: -1000, occurrenceOverrides: [], saves: 0, ...extra
    };
    s.save = async () => { s.saves++; };
    return s;
}

test('a delete with no end switches the schedule off where it begins, once', async () => {
    const s = schedule({ occurrenceOverrides: [deletedFrom('2027-01-01')] });
    await advanceNextDatePastPosted(s, new Set());
    await advanceNextDatePastPosted(s, new Set());
    assert.equal(s.active, false);
    assert.equal(s.nextDate.getTime(), day('2027-01-01').getTime());
    assert.equal(s.saves, 1);
});

test('a next date already pushed far ahead comes back to where the delete begins', async () => {
    const s = schedule({ nextDate: day('2110-05-01'), occurrenceOverrides: [deletedFrom('2027-01-01')] });
    await advanceNextDatePastPosted(s, new Set());
    assert.equal(s.nextDate.getTime(), day('2027-01-01').getTime());
    assert.equal(s.active, false);
});

test('a delete of two occurrences is stepped over and the schedule stays on', async () => {
    const s = schedule({ occurrenceOverrides: [{ occurrenceDate: day('2027-01-01'), occurrenceCount: 2, skip: true }] });
    await advanceNextDatePastPosted(s, new Set());
    assert.equal(s.nextDate.getTime(), day('2027-03-01').getTime());
    assert.equal(s.active, true);
});

test('passing the end date switches a recurring schedule off', async () => {
    const s = schedule({ endDate: day('2027-01-01') });
    await advanceNextDatePastPosted(s, new Set([day('2027-01-01').getTime()]));
    assert.equal(s.active, false);
});

test('occurrences before a later delete are still shown, and none once it is reached', async (t) => {
    t.mock.method(Transaction, 'find', () => ({ select: () => ({ lean: async () => [] }) }));
    const s = schedule({ occurrenceOverrides: [deletedFrom('2027-03-01')] });
    const shown = await projectSchedule(s, day('2027-12-01'), day('2026-12-01'));
    assert.deepEqual(shown.map((o) => o.occurrenceDate.getTime()), [day('2027-01-01').getTime(), day('2027-02-01').getTime()]);
    assert.equal(s.active, true);

    s.nextDate = day('2027-03-01');
    assert.deepEqual(await projectSchedule(s, day('2027-12-01'), day('2026-12-01')), []);
    assert.equal(s.active, false);
});

test('a later or removed end date means the schedule has not ended', () => {
    const ended = schedule({ nextDate: day('2027-02-01'), endDate: day('2027-01-15') });
    assert.equal(hasEnded(ended), true);
    assert.equal(hasEnded({ ...ended, endDate: null }), false);
    assert.equal(hasEnded({ ...ended, endDate: day('2027-06-01') }), false);
});
