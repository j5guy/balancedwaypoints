const test = require('node:test');
const assert = require('node:assert/strict');
const { todayInZone, toCalendarDate } = require('../utils/timezone');

// Dates are calendar days stored as UTC midnight; "today" must be the person's own day, not the UTC day.

const iso = (d) => d.toISOString();

test('23:30 in New York on the 31st is still the 31st, although it is already April 1 in UTC', () => {
    const now = new Date('2026-04-01T03:30:00.000Z'); // 23:30 EDT on March 31
    assert.equal(iso(todayInZone('America/New_York', now)), '2026-03-31T00:00:00.000Z');
});

test('the same holds in winter (EST, UTC-5)', () => {
    const now = new Date('2026-01-01T04:30:00.000Z'); // 23:30 EST on December 31
    assert.equal(iso(todayInZone('America/New_York', now)), '2025-12-31T00:00:00.000Z');
});

test('a zone ahead of UTC gets its own, later day', () => {
    const now = new Date('2026-03-31T20:30:00.000Z'); // 06:30 on April 1 in Sydney
    assert.equal(iso(todayInZone('Australia/Sydney', now)), '2026-04-01T00:00:00.000Z');
});

test('toCalendarDate keeps the written day of a date string, with or without a time', () => {
    assert.equal(iso(toCalendarDate('2026-03-31')), '2026-03-31T00:00:00.000Z');
    assert.equal(iso(toCalendarDate('2026-03-31T23:30:00-04:00')), '2026-03-31T00:00:00.000Z');
    assert.equal(iso(toCalendarDate('2026-03-31T23:30:00.000Z')), '2026-03-31T00:00:00.000Z');
});

test('toCalendarDate takes the UTC day of a Date and rejects things that are not dates', () => {
    assert.equal(iso(toCalendarDate(new Date('2026-03-31T15:45:00.000Z'))), '2026-03-31T00:00:00.000Z');
    assert.equal(toCalendarDate('2026-02-30'), null);
    assert.equal(toCalendarDate('not a date'), null);
    assert.equal(toCalendarDate(null), null);
    assert.equal(toCalendarDate(new Date('nope')), null);
});
