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

module.exports = { isValidTimezone, listTimezones };
