// IANA timezone helpers shared by the user preference, the admin default,
// and the DEFAULT_TIMEZONE env fallback.
function isValidTimezone(tz) {
    if (typeof tz !== 'string' || !tz.trim()) return false;
    try {
        new Intl.DateTimeFormat('en-US', { timeZone: tz });
        return true;
    } catch (err) {
        return false;
    }
}

function listTimezones() {
    return typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
}

// Dates in this app are bare calendar days stored as UTC midnight (the register formats them with
// timeZone: 'UTC' and budget months are cut at UTC midnight). Storing a real instant instead shifts a row to
// the next day, and on the last evening of a month into the next budget month.

// Today's calendar day in the given zone, as UTC midnight of that day. At 23:30 on March 31 in New York this
// is March 31, even though the instant is already April 1 in UTC.
function todayInZone(timeZone, now = new Date()) {
    const ymd = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
    return new Date(`${ymd}T00:00:00.000Z`);
}

// Any date the client or a file sends -> UTC midnight of its calendar day, or null if it isn't a date. A
// string that starts YYYY-MM-DD keeps that day (even with a time or offset after it, the day the writer
// meant); a Date uses its UTC day.
function toCalendarDate(value) {
    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? null : new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
    }
    if (typeof value !== 'string') return null;
    const match = /^(\d{4}-\d{2}-\d{2})(?!\d)/.exec(value.trim());
    if (match) {
        const day = new Date(`${match[1]}T00:00:00.000Z`);
        return Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== match[1] ? null : day;
    }
    return toCalendarDate(new Date(value));
}

module.exports = { isValidTimezone, listTimezones, todayInZone, toCalendarDate };
