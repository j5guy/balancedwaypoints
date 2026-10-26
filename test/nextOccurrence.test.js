const test = require('node:test');
const assert = require('node:assert/strict');
const nextOccurrence = require('../services/schedules/nextOccurrence');
const { advanceOccurrences, occurrencesBetween, firstOccurrenceOnOrAfter } = nextOccurrence;

// Table-driven checks of the recurrence stepping that auto-enter, projection and overrides all rely on.
// Dates are calendar days at UTC midnight, written here as YYYY-MM-DD.

const day = (ymd) => new Date(`${ymd}T00:00:00.000Z`);
const ymd = (d) => d.toISOString().slice(0, 10);

const lastDay = { kind: 'dayOfMonth', day: -1 };
const the31st = { kind: 'dayOfMonth', day: 31 };
const the30th = { kind: 'dayOfMonth', day: 30 };
const the15th = { kind: 'dayOfMonth', day: 15 };
const secondWed = { kind: 'ordinalWeekday', weekday: 3, ordinals: [2] };
const secondAndLastWed = { kind: 'ordinalWeekday', weekday: 3, ordinals: [2, -1] };
const lastFri = { kind: 'ordinalWeekday', weekday: 5, ordinals: [-1] };

const steps = (name, frequency, rows) => {
    for (const [from, expected] of rows) {
        test(`${name}: ${from} -> ${expected}`, () => {
            assert.equal(ymd(nextOccurrence(day(from), frequency)), expected);
        });
    }
};

steps('last day of month', lastDay, [
    ['2026-01-31', '2026-02-28'],
    ['2028-01-31', '2028-02-29'],   // leap year
    ['2026-02-28', '2026-03-31'],
    ['2026-03-31', '2026-04-30'],
    ['2026-12-31', '2027-01-31']    // year rollover
]);

steps('day 31 clamps to short months', the31st, [
    ['2026-01-31', '2026-02-28'],
    ['2026-02-28', '2026-03-31'],
    ['2026-03-31', '2026-04-30']
]);

steps('day 30 clamps in February', the30th, [
    ['2026-01-30', '2026-02-28'],
    ['2026-02-28', '2026-03-30']
]);

steps('day 15', the15th, [
    ['2026-01-15', '2026-02-15'],
    ['2026-12-15', '2027-01-15']
]);

steps('2nd Wednesday', secondWed, [
    ['2026-01-14', '2026-02-11'],
    ['2026-12-09', '2027-01-13']
]);

steps('2nd and last Wednesday', secondAndLastWed, [
    ['2026-01-14', '2026-01-28'],   // both ordinals recur
    ['2026-01-28', '2026-02-11']
]);

steps('last Friday (4- and 5-Friday months)', lastFri, [
    ['2026-01-30', '2026-02-27'],
    ['2026-02-27', '2026-03-27'],
    ['2026-12-25', '2027-01-29']    // year rollover into a 5-Friday month
]);

steps('every 1 month (interval)', { unit: 'months', interval: 1 }, [
    ['2026-01-15', '2026-02-15'],
    ['2026-12-15', '2027-01-15']
]);

steps('every 2 weeks across the US spring-forward weekend (UTC arithmetic is immune to DST)', { unit: 'weeks', interval: 2 }, [
    ['2026-03-05', '2026-03-19'],
    ['2026-10-29', '2026-11-12']    // across fall-back
]);

steps('every 30 days', { unit: 'days', interval: 30 }, [
    ['2026-03-01', '2026-03-31'],
    ['2028-02-01', '2028-03-02']
]);

steps('every year', { unit: 'years', interval: 1 }, [
    ['2026-06-10', '2027-06-10']
]);

test('stepping never lands at a time other than UTC midnight', () => {
    for (const frequency of [lastDay, secondWed, lastFri, { unit: 'weeks', interval: 1 }, { unit: 'months', interval: 1 }]) {
        assert.equal(nextOccurrence(day('2026-03-07'), frequency).toISOString().slice(10), 'T00:00:00.000Z');
    }
});

test('firstOccurrenceOnOrAfter keeps a date that already matches the rule and snaps others forward', () => {
    assert.equal(ymd(firstOccurrenceOnOrAfter(day('2026-02-28'), lastDay)), '2026-02-28');
    assert.equal(ymd(firstOccurrenceOnOrAfter(day('2026-02-10'), lastDay)), '2026-02-28');
    assert.equal(ymd(firstOccurrenceOnOrAfter(day('2026-01-14'), secondWed)), '2026-01-14');
    assert.equal(ymd(firstOccurrenceOnOrAfter(day('2026-01-15'), secondWed)), '2026-02-11');
});

test('advanceOccurrences and occurrencesBetween are inverses', () => {
    assert.equal(ymd(advanceOccurrences(day('2026-01-31'), lastDay, 0)), '2026-01-31');
    assert.equal(ymd(advanceOccurrences(day('2026-01-31'), lastDay, 3)), '2026-04-30');
    assert.equal(occurrencesBetween(day('2026-01-31'), day('2026-04-30'), lastDay), 3);
});
