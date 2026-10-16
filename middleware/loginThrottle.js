// Per-account growing delay for failed sign-ins. The per-IP limiters (middleware/rateLimit.js) stop one
// address hammering the form, but a guesser with many addresses can still go at a single account; this
// counts failures per account name instead, and makes each failure past the free few cost more waiting
// than the last.
//
//   failures 1-5   no delay
//   failure 6      30 seconds, then 1 min, 2 min, 4 min, 8 min, and 15 min for every failure after that
//
// Design choices (keep them if you copy this module into another app):
//  - Keyed on the name typed, whether or not an account with that name exists, so the "try again in N
//    minutes" reply can't be used to find out which accounts exist.
//  - Attempts made during a delay are refused before the password is checked and do NOT extend the delay,
//    so a real user who keeps pressing Sign in doesn't dig the hole deeper, and the wait is capped, so
//    an attacker can't lock someone out for more than 15 minutes at a stretch.
//  - A success, or a completed password reset, clears the count. So does an hour with no failures.
//  - In memory, like the per-IP limiters: a restart clears it, and several instances each keep their own.
//    The table is capped so random names can't grow it without bound.
//
// Usage: call check() before looking the password up; call fail() when it is wrong; call succeed() when
// it is right. `scope` keeps different sign-in methods (here: 'local' and 'ldap') apart.
const FREE_FAILURES = 5;
const BASE_DELAY_MS = 30 * 1000;
const MAX_DELAY_MS = 15 * 60 * 1000;
const FORGET_AFTER_MS = 60 * 60 * 1000;
const MAX_TRACKED = 10000;

const table = new Map(); // key -> { fails, until, last }

const keyFor = (scope, name) => `${scope}:${String(name || '').toLowerCase().trim().slice(0, 254)}`;

function prune(now) {
    for (const [k, v] of table) if (v.until <= now && now - v.last > FORGET_AFTER_MS) table.delete(k);
}
setInterval(() => prune(Date.now()), 15 * 60 * 1000).unref();

// { blocked: false } or { blocked: true, retryAfterSec }.
function check(scope, name, now = Date.now()) {
    const rec = table.get(keyFor(scope, name));
    if (!rec || rec.until <= now) return { blocked: false };
    return { blocked: true, retryAfterSec: Math.ceil((rec.until - now) / 1000) };
}

// Records a wrong password. Returns { delayMs } (0 while still inside the free failures) so the caller can log it.
function fail(scope, name, now = Date.now()) {
    const key = keyFor(scope, name);
    let rec = table.get(key);
    if (rec && now - rec.last > FORGET_AFTER_MS) rec = null;
    if (!rec) {
        if (table.size >= MAX_TRACKED) {
            prune(now);
            if (table.size >= MAX_TRACKED) table.delete(table.keys().next().value); // oldest entry
        }
        rec = { fails: 0, until: 0, last: now };
    }
    rec.fails += 1;
    rec.last = now;
    const delayMs = rec.fails <= FREE_FAILURES
        ? 0
        : Math.min(BASE_DELAY_MS * 2 ** (rec.fails - FREE_FAILURES - 1), MAX_DELAY_MS);
    rec.until = delayMs ? now + delayMs : 0;
    table.delete(key); // re-insert so Map order stays oldest-first
    table.set(key, rec);
    return { delayMs };
}

function succeed(scope, name) {
    table.delete(keyFor(scope, name));
}

const waitText = (retryAfterSec) => {
    const mins = Math.ceil(retryAfterSec / 60);
    return retryAfterSec < 60 ? `${retryAfterSec} seconds` : `${mins} minute${mins === 1 ? '' : 's'}`;
};

module.exports = { check, fail, succeed, waitText, FREE_FAILURES, BASE_DELAY_MS, MAX_DELAY_MS };
