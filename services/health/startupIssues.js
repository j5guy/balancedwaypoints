// Problems found while starting up that the app can run through but an administrator should fix (for example a
// database index that couldn't be built). Kept in memory; shown to admins as a banner (views/components/nav.ejs)
// and written to the log. Cleared by the check that raised it once the problem is gone.
const issues = new Map(); // key -> { message }

function add(key, message) {
    issues.set(key, { key, message });
}

function clear(key) {
    issues.delete(key);
}

function list() {
    return [...issues.values()];
}

module.exports = { add, clear, list };
