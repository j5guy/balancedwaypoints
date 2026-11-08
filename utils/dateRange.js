// Date-range helpers shared by the reports and the transaction list.

// A bare YYYY-MM-DD `to` means "through the end of that day". new Date('2026-10-31') is that day's midnight, so
// `$lte` on it would leave out every row stamped later that day (bank-synced rows made before 1.9.4 carry the bank's
// time of day). Anything that is not a bare date (an ISO timestamp, a Date) is returned unchanged.
function endOfDay(to) {
    return /^\d{4}-\d{2}-\d{2}$/.test(String(to || '')) ? `${to}T23:59:59.999Z` : to;
}

module.exports = { endOfDay };
