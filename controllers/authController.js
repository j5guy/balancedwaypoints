const bcrypt = require('bcrypt');
const usersDb = require('../services/database/users');
const { provisionUser } = require('../services/auth/provisionUser');
const { adminEmail, signupDisabled } = require('../config/config');
const { resolveLdapConfig, authenticateLdap } = require('../config/ldapAuth');
const passwordResetsDb = require('../services/database/passwordResets');
const systemMailer = require('../services/mail/systemMailer');
const userMailer = require('../services/mail/userMailer');
const passwordResetEmail = require('../services/mail/passwordResetEmail');
const appUrl = require('../services/settings/appUrl');
const loginThrottle = require('../middleware/loginThrottle');
const { LIMITS, firstProblem, checkEmail, checkPassword, checkText } = require('../utils/validate');
const { revokeSessions } = require('../middleware/sessionGuard');
const THEME_COLOR_FIELDS =require('../utils/themeColorFields');
const logger = require('../utils/logger');
const { isValidTimezone } = require('../utils/timezone');

const BCRYPT_ROUNDS = 12;

// The LDAP client hands back a multi-valued directory attribute as an array
// regardless of how many values it actually has (schema-dependent — many
// directories don't declare mail/cn SINGLE-VALUE) — this normalizes either
// shape to the one value callers actually want.
function firstValue(v) {
    return Array.isArray(v) ? v[0] : v;
}

function tooManyFailures(res, retryAfterSec) {
    res.set('Retry-After', String(retryAfterSec));
    return res.status(429).json({ error: `Too many failed sign-in attempts. Try again in ${loginThrottle.waitText(retryAfterSec)}.` });
}

// Counts a wrong password and logs the moment a delay starts (not every attempt after it).
function noteFailure(scope, name, req) {
    const { delayMs } = loginThrottle.fail(scope, name);
    if (delayMs) logger.warn(`Sign-in delayed ${Math.round(delayMs / 1000)}s after repeated failures for "${name}" (${scope}) from ${req.ip}`);
}

// A new session id at every sign-in, so an id an attacker planted or learned before login is useless afterwards
// (session fixation). The old session's contents are discarded; establishSession fills the new one.
const regenerateSession = (req) => new Promise((resolve, reject) => {
    req.session.regenerate((err) => (err ? reject(err) : resolve()));
});

function establishSession(req, user) {
    req.session.userId = user._id;
    req.session.email = user.email;
    req.session.displayName = user.displayName;
    req.session.isAdmin = user.isAdmin;
    // When this sign-in began. A hosted build ends any session older than the
    // account's last password change (passwordChangedAt in models/user.js).
    req.session.authAt = Date.now();
    // Denormalized into the session so views/components/head.ejs can apply
    // it on every page render without a DB round-trip — see server.js's
    // res.locals.themeColors. Kept in sync on save below whenever it changes,
    // so an edit takes effect immediately rather than waiting for next login.
    req.session.themeColors = user.themeColors;
    // Denormalized so routes/pages.js's '/' redirect doesn't need a DB
    // round-trip either — kept in sync in updatePreferences below.
    req.session.homeDashboard = user.preferences.homeDashboard;
    req.session.businessMode = !!user.preferences.businessMode;
    // null = follow the instance default; resolved per-request in server.js.
    req.session.timezone = user.preferences.timezone || null;
}

async function signup(req, res) {
    const email = String((req.body || {}).email || '').toLowerCase().trim();
    const password = String((req.body || {}).password || '');
    const displayName = String((req.body || {}).displayName || '').trim() || email.split('@')[0];

    if (!email || !password) return res.status(400).json({ error: 'Email and password are required' });
    const problem = firstProblem(
        checkEmail(email),
        checkPassword(password),
        checkText('Display name', displayName, { max: LIMITS.displayName })
    );
    if (problem) return res.status(400).json({ error: problem });

    const existing = await usersDb.findByEmail(email);
    if (existing) return res.status(409).json({ error: 'An account with that email already exists' });

    // Refused before the (slow) password hash when sign-up is closed; provisionUser checks again for the race.
    if (signupDisabled && (await usersDb.count()) > 0) return res.status(403).json({ error: 'Sign-up is turned off on this server. Ask an administrator for an account.' });
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

    // Whether this is the administrator (the first account, atomically; ADMIN_EMAIL only while no administrator exists) and
    // whether sign-up is closed are decided in provisionUser, so two sign-ups at once can't both be first.
    let provisioned;
    try {
        provisioned = await provisionUser({
            email, displayName, passwordHash, lastLoginAt: new Date(),
            // Defaults the notify-email used by schedule/weekly-report emails
            // (see models/user.js) to the login email — editable later from My
            // Account. LDAP accounts don't get this default (no guaranteed email
            // from the directory); see loginLdap below.
            notifyEmail: email
        }, { adminEmail, refuseIfSignupClosed: signupDisabled });
    } catch (err) {
        if (err.code === 11000) return res.status(409).json({ error: 'An account with that email already exists' });
        throw err;
    }
    if (provisioned.closed) return res.status(403).json({ error: 'Sign-up is turned off on this server. Ask an administrator for an account.' });
    const { user } = provisioned;
    const isAdmin = user.isAdmin;
    await regenerateSession(req);
    establishSession(req, user);
    logger.info(`New signup: ${email}${isAdmin ? ' (admin)' : ''}`);
    req.session.save((err) => {
        if (err) logger.error('Session save error: ' + err.message);
        res.status(201).json({ email: user.email, displayName: user.displayName, isAdmin: user.isAdmin });
    });
}

// Compared against when there is no account, or one with no local password, so that every wrong sign-in does the same
// bcrypt work (same cost as real passwords) and the response time doesn't say which accounts exist.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12);

async function login(req, res) {
    const email = String((req.body || {}).email || '').toLowerCase().trim();
    const password = String((req.body || {}).password || '');
    if (!email || !password) return res.status(400).json({ error: 'Email and password are required' });

    // Growing delay per account name (middleware/loginThrottle.js), checked before the password is
    // looked at, and keyed on what was typed whether or not that account exists.
    const wait = loginThrottle.check('local', email);
    if (wait.blocked) return tooManyFailures(res, wait.retryAfterSec);

    const user = await usersDb.findByEmailWithPassword(email);
    // passwordHash is only set for authSource:'local' accounts; one compare is always run (see DUMMY_HASH)
    const match = await bcrypt.compare(password, user?.passwordHash || DUMMY_HASH);
    const valid = !!user?.passwordHash && match;
    if (!valid) {
        noteFailure('local', email, req);
        return res.status(401).json({ error: 'Invalid email or password' });
    }
    loginThrottle.succeed('local', email);

    user.lastLoginAt = new Date();
    await user.save();
    await regenerateSession(req);
    establishSession(req, user);
    logger.info(`Login: ${email}`);
    req.session.save((err) => {
        if (err) logger.error('Session save error: ' + err.message);
        res.json({ email: user.email, displayName: user.displayName, isAdmin: user.isAdmin });
    });
}

// Public — the login page uses this to decide whether to show the LDAP
// login option at all, so it isn't presented when nobody's configured it.
async function ldapStatus(req, res) {
    const config = await resolveLdapConfig().catch(() => null);
    res.json({ enabled: !!(config && config.enabled) });
}

async function loginLdap(req, res) {
    const username = String((req.body || {}).username || '').trim();
    const password = String((req.body || {}).password || '');
    if (!username || !password) return res.status(400).json({ error: 'Username and password are required' });

    const config = await resolveLdapConfig();
    if (!config || !config.enabled) return res.status(400).json({ error: 'LDAP login is not enabled' });

    // Same per-account growing delay as the local login. It also spares the directory from repeated
    // bad binds (which can lock the account there too).
    const wait = loginThrottle.check('ldap', username);
    if (wait.blocked) return tooManyFailures(res, wait.retryAfterSec);

    let entry;
    try {
        entry = await authenticateLdap(config, username, password);
    } catch (err) {
        if (err.serverSide) {
            // The directory or its configuration is at fault (unreachable or timed out, the service account cannot sign in, an
            // ambiguous search, a bad search base, a certificate that can't be verified), not the person's password. Say so,
            // log it where an administrator will look, and don't count it against them: they would otherwise get "Invalid
            // username or password" and growing delays for something they can't fix. (The bind never reached their password.)
            logger.error(`LDAP sign-in for "${username}" failed on the server side: ${err.message}`);
            if (/connection error/i.test(err.message) && /cert|self[- ]signed|unable to verify/i.test(err.message)) {
                return res.status(503).json({ error: 'The directory\'s certificate couldn\'t be verified. Log in with your email instead, and ask an administrator to change this on Admin > LDAP.' });
            }
            return res.status(503).json({ error: 'Directory sign-in isn\'t working right now. Log in with your email instead, or ask an administrator to check Admin > LDAP.' });
        }
        logger.info(`LDAP login failed for "${username}": ${err.message}`);
        noteFailure('ldap', username, req);
        return res.status(401).json({ error: 'Invalid username or password' });
    }
    loginThrottle.succeed('ldap', username);

    // Directory attributes like uid/sAMAccountName use caseIgnoreMatch (RFC
    // 4517) — that's why authenticateLdap above already resolved "Alex" and
    // "alex" to the same entry. Our own bookkeeping (lookup/storage/fallback
    // email) needs to normalize case the same way, or the two spellings
    // split into separate accounts here even though the directory treats
    // them as one.
    const ldapUsername = username.toLowerCase();

    let user = await usersDb.findByLdapUsername(ldapUsername);
    if (!user) {
        // No guaranteed `mail` attribute in every directory — fall back to a
        // clearly-non-routable placeholder; the user sets a real notifyEmail
        // themselves from My Account before any email actually goes out.
        // The LDAP client returns a multi-valued attribute (schema-dependent — e.g.
        // OpenLDAP's mail/cn aren't SINGLE-VALUE) as an array even with just
        // one value, so `.toLowerCase()` on a raw entry.mail would throw for
        // those directories — firstValue unwraps that before use.
        const email = (firstValue(entry.mail) || `${ldapUsername}@ldap.local`).toLowerCase();
        const displayName = firstValue(entry.displayName) || firstValue(entry.cn) || username;

        const emailConflict = await usersDb.findByEmail(email);
        if (emailConflict) {
            logger.error(`LDAP login for "${username}" resolved to email "${email}", which already belongs to a different account`);
            return res.status(409).json({ error: 'An account with this email already exists — ask an admin to resolve this' });
        }

        // Same rules as sign-up (first account atomically; ADMIN_EMAIL only while no administrator exists). Directory accounts
        // are provisioned even when local sign-up is closed.
        try {
            ({ user } = await provisionUser({
                email, displayName, authSource: 'ldap', ldapUsername, lastLoginAt: new Date()
            }, { adminEmail }));
        } catch (err) {
            if (err.code === 11000) return res.status(409).json({ error: 'An account with this email already exists — ask an admin to resolve this' });
            throw err;
        }
        const isAdmin = user.isAdmin;
        logger.info(`New LDAP-provisioned account: ${ldapUsername}${isAdmin ? ' (admin)' : ''}`);
    } else {
        // Self-heal: LDAP is the source of truth for these two fields. A
        // directory entry missing `mail` at signup time falls back to a
        // placeholder above (see the `!user` branch) — if the directory now
        // returns a real value (attribute added later, or this run just
        // returns something new), pick it up here instead of staying stuck
        // on the placeholder forever. Skipped if the new email would belong
        // to a different existing account already — never silently merge
        // two accounts into one email.
        const freshEmail = firstValue(entry.mail) ? firstValue(entry.mail).toLowerCase() : null;
        const freshDisplayName = firstValue(entry.displayName) || firstValue(entry.cn) || null;
        if (freshEmail && freshEmail !== user.email) {
            const conflict = await usersDb.findByEmail(freshEmail);
            if (!conflict || String(conflict._id) === String(user._id)) {
                user.email = freshEmail;
            } else {
                logger.error(`LDAP login for "${username}": directory email "${freshEmail}" already belongs to a different account — not updating`);
            }
        }
        if (freshDisplayName && freshDisplayName !== user.displayName) {
            user.displayName = freshDisplayName;
        }
        user.lastLoginAt = new Date();
        await user.save();
    }

    await regenerateSession(req);
    establishSession(req, user);
    logger.info(`LDAP login: ${username}`);
    req.session.save((err) => {
        if (err) logger.error('Session save error: ' + err.message);
        res.json({ email: user.email, displayName: user.displayName, isAdmin: user.isAdmin });
    });
}

// ── Password reset ──
// Always answers the same way, whether or not the address belongs to an
// account, and does the sending after replying so timing doesn't give it away.
// Delivery, first that applies: the instance's own mail server (SMTP_* env),
// then the person's own configured server. With neither, nothing is sent and
// the page tells them to ask an administrator for a link (Admin > Users).
async function forgotPassword(req, res) {
    const email = String((req.body || {}).email || '').toLowerCase().trim();
    res.json({ ok: true });
    if (!email) return;

    try {
        const user = await usersDb.findByEmail(email);
        // LDAP accounts keep their password in the directory.
        if (!user || user.authSource !== 'local') return;
        if (await passwordResetsDb.requestedRecently(user._id)) return;

        const useSystem = await systemMailer.isConfigured();
        const canSend = useSystem || userMailer.resolveUserSmtp(user);
        if (!canSend) {
            logger.info(`Password reset requested for ${user.email}, but no mail server is available (configure Admin > Mail Server, or ask an admin for a link)`);
            return;
        }

        const token = await passwordResetsDb.issue(user._id, 'self');
        const message = passwordResetEmail(token, appUrl.resolveBaseUrl(user.preferences && user.preferences.appBaseUrl));
        const sent = useSystem
            ? await systemMailer.sendSystemMail({ to: user.email, ...message })
            : await userMailer.sendMailAsUser(user, { ...message, to: user.email });
        if (!sent) await passwordResetsDb.removeForUser(user._id);
        else logger.info(`Password reset link sent to ${user.email}`);
    } catch (err) {
        logger.error('Forgot password failed: ' + err.message);
    }
}

async function checkResetToken(req, res) {
    res.json({ valid: await passwordResetsDb.isValid(String(req.query.token || '')) });
}

async function resetPassword(req, res) {
    const token = String((req.body || {}).token || '');
    const password = String((req.body || {}).password || '');
    const passwordProblem = checkPassword(password);
    if (passwordProblem) return res.status(400).json({ error: passwordProblem });

    const userId = await passwordResetsDb.consume(token);
    if (!userId) return res.status(400).json({ error: 'This link has expired or was already used. Ask for a new one.' });

    const user = await usersDb.findById(userId);
    if (!user || user.authSource !== 'local') return res.status(400).json({ error: 'This link has expired or was already used. Ask for a new one.' });

    user.passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    user.passwordChangedAt = new Date();
    await user.save();
    await passwordResetsDb.removeForUser(user._id);
    await revokeSessions(user._id); // whoever was signed in with the old password is signed out everywhere
    loginThrottle.succeed('local', user.email); // owner proved control of the account; lift any sign-in delay
    logger.info(`Password reset completed for ${user.email}`);
    res.json({ ok: true });
}

function logout(req, res) {
    const email = req.session.email;
    req.session.destroy((err) => {
        if (err) logger.error('Logout error: ' + err.message);
        res.clearCookie('connect.sid');
        logger.info(`Logout: ${email}`);
        res.json({ ok: true });
    });
}

function me(req, res) {
    if (!req.session.userId) return res.status(401).json({ error: 'Not authenticated' });
    res.json({ email: req.session.email, displayName: req.session.displayName, isAdmin: req.session.isAdmin });
}

// Register display preferences (which columns show, whether/how far out to
// show upcoming schedules) — persisted on the User doc so they follow
// whoever's logged in, not tied to one browser. See models/user.js.
async function getPreferences(req, res) {
    const user = await usersDb.findById(req.session.userId);
    if (!user) return res.status(404).json({ error: 'Not found' });
    res.json({
        homeDashboard: user.preferences.homeDashboard,
        registerSort: user.preferences.registerSort,
        registerMask: user.preferences.registerMask,
        registerColumns: user.preferences.registerColumns,
        registerColumnOrder: user.preferences.registerColumnOrder,
        registerColumnWidths: user.preferences.registerColumnWidths || {},
        upcomingSchedules: user.preferences.upcomingSchedules,
        registerHistory: user.preferences.registerHistory,
        weeklyReportEmail: user.preferences.weeklyReportEmail,
        dashboard: user.preferences.dashboard,
        badgeColors: user.preferences.badgeColors,
        quickAccountLinks: user.preferences.quickAccountLinks,
        notifyEmail: user.notifyEmail,
        themeColors: user.themeColors
    });
}

// Only null/undefined/empty-string values are treated as "reset to
// default" — anything else must look like a hex color, so a stray typo in
// a color field can't inject arbitrary CSS into the <style> block
// views/components/head.ejs builds from this (it interpolates the value
// directly, unescaped, since a real hex color needs no escaping).
const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;

function sanitizeThemeColorGroup(input, existing) {
    const result = {};
    for (const [key] of THEME_COLOR_FIELDS) {
        result[key] = existing[key];
        if (!(key in (input || {}))) continue;
        const value = input[key];
        if (!value) result[key] = null;
        else if (HEX_COLOR_RE.test(value)) result[key] = value;
        // Silently ignored if it's neither empty nor a valid hex color —
        // the color <input> in the UI can't produce anything else anyway.
    }
    return result;
}

// The register's reorderable columns — the source of truth both
// registerColumns (show/hide) and registerColumnOrder (left-to-right order)
// validate against. Mirrors public/js/register.js's own COLUMN_LABELS keys;
// keep the two in sync by hand (client-side code can't require() this file).
const REGISTER_COLUMN_KEYS = ['date', 'payee', 'category', 'notes', 'tags', 'amount', 'balance', 'cleared'];

// Only accepts a value that's a permutation of REGISTER_COLUMN_KEYS (same
// length, no duplicates, no unknown keys) — anything else is silently
// ignored (keeping whatever order was already stored) rather than trying to
// partially repair it, same "reject, don't guess" stance the rest of this
// file takes with malformed input. public/js/register.js separately
// tolerates a stored order that's missing a key (e.g. a column added in a
// later release) by appending it at render time — this validation just
// guards against corrupt/malicious input at save time.
function sanitizeColumnOrder(input, existing) {
    if (!Array.isArray(input) || input.length !== REGISTER_COLUMN_KEYS.length) return existing;
    const unique = new Set(input);
    if (unique.size !== REGISTER_COLUMN_KEYS.length) return existing;
    for (const key of unique) {
        if (!REGISTER_COLUMN_KEYS.includes(key)) return existing;
    }
    return input;
}

// Notes is excluded from resizing (it's the flexible column — see
// models/user.js's registerColumnWidths). The bounds keep a stray drag (or a
// malicious request) from producing a column that's invisible or wider than
// any screen; anything outside the known keys or not a finite number is
// dropped rather than rejecting the whole payload, same best-effort stance as
// sanitizeQuickAccountLinks. Unlike registerColumnOrder this REPLACES the
// stored map wholesale — the client always sends the full set, which is what
// lets "reset to defaults" be just an empty object.
const RESIZABLE_COLUMN_KEYS = REGISTER_COLUMN_KEYS.filter((key) => key !== 'notes');
const MIN_COLUMN_WIDTH_PX = 20;
const MAX_COLUMN_WIDTH_PX = 500;
function sanitizeColumnWidths(input) {
    const result = {};
    if (!input || typeof input !== 'object') return result;
    for (const key of RESIZABLE_COLUMN_KEYS) {
        const n = Number(input[key]);
        if (input[key] === null || input[key] === undefined || !Number.isFinite(n)) continue;
        result[key] = Math.min(MAX_COLUMN_WIDTH_PX, Math.max(MIN_COLUMN_WIDTH_PX, Math.round(n)));
    }
    return result;
}

// Same validation as sanitizeThemeColorGroup above, just over the flat
// {scheduled, due, autopay} shape instead of a per-theme field list — see
// models/user.js's preferences.badgeColors.
const BADGE_COLOR_FIELDS = ['scheduled', 'due', 'autopay'];
function sanitizeBadgeColors(input, existing) {
    const result = {};
    for (const key of BADGE_COLOR_FIELDS) {
        result[key] = existing[key];
        if (!(key in (input || {}))) continue;
        const value = input[key];
        if (!value) result[key] = null;
        else if (HEX_COLOR_RE.test(value)) result[key] = value;
    }
    return result;
}

// Widget types the Dashboard page (views/dashboard/index.ejs) knows how to
// render — kept here (not just client-side) so a request can't smuggle an
// arbitrary string into preferences.dashboard.widgets. Object.assign (used
// for the simpler flat sub-objects below) would replace the array wholesale
// with no validation, so this gets its own sanitizer, same reasoning as
// sanitizeThemeColorGroup above.
const DASHBOARD_WIDGETS = ['summary', 'totalIncome', 'totalExpense', 'netBudget', 'netWorth', 'cashFlow', 'forecast', 'spendingPie', 'accountBalance'];
const DASHBOARD_DATE_RANGES = ['month', 'last3', 'last6', 'last12', 'year', 'all'];
const DASHBOARD_ALIGNS = ['left', 'center', 'right'];
const DASHBOARD_FORECAST_UNITS = ['days', 'weeks', 'months', 'years'];
const OBJECT_ID_RE = /^[0-9a-fA-F]{24}$/;

function clampInt(value, fallback, min, max) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
}

// Each widget instance is { id, type, accountId, ...forecast-only fields }
// — see models/user.js's preferences.dashboard.widgets for why these are
// instances rather than a plain type list (repeatable, per-account
// "totals"/forecast widgets). `id` just needs to be a non-empty string (the
// client generates it; it's an opaque drag-reorder/remove key, not
// something this needs to police the shape of), `type` must be one of the
// known widget types, and `accountId` is either a well-formed ObjectId
// string or null ("all accounts") — this doesn't verify the account still
// exists, same light-touch validation level as the rest of this file (a
// stale/deleted account id just makes that one widget instance render
// empty, not a security concern in a single-household app where account
// ids aren't secret). The forecast-only numeric fields are clamped (not
// just type-checked) since services/reports/forecast.js's past segment
// loops day-by-day over the requested window — an unbounded amount could
// otherwise turn into an expensive query from a single bad request.
function sanitizeDashboardWidgets(input) {
    const seenIds = new Set();
    const widgets = [];
    for (const w of input) {
        if (!w || typeof w.id !== 'string' || !w.id || seenIds.has(w.id)) continue;
        if (!DASHBOARD_WIDGETS.includes(w.type)) continue;
        seenIds.add(w.id);
        const entry = {
            id: w.id,
            type: w.type,
            accountId: typeof w.accountId === 'string' && OBJECT_ID_RE.test(w.accountId) ? w.accountId : null
        };
        if (w.type === 'forecast') {
            entry.pastAmount = clampInt(w.pastAmount, 10, 1, 1000);
            entry.pastUnit = DASHBOARD_FORECAST_UNITS.includes(w.pastUnit) ? w.pastUnit : 'days';
            entry.futureAmount = clampInt(w.futureAmount, 6, 1, 1000);
            entry.futureUnit = DASHBOARD_FORECAST_UNITS.includes(w.futureUnit) ? w.futureUnit : 'months';
            entry.thresholdCents = clampInt(w.thresholdCents, 100000, 0, 100000000);
        }
        if (w.type === 'spendingPie') {
            entry.selectedCategoryIds = Array.isArray(w.selectedCategoryIds)
                ? [...new Set(w.selectedCategoryIds.filter(id => typeof id === 'string' && OBJECT_ID_RE.test(id)))]
                : [];
            entry.pieTopN = w.pieTopN === 10 ? 10 : 5;
        }
        widgets.push(entry);
    }
    return widgets;
}

// preferences.quickAccountLinks (models/user.js) is { [accountId]: [otherAccountId, ...] }
// keyed dynamically by whatever accounts exist, so — unlike the fixed-key
// sub-objects above — this can't be validated with a whitelist of known
// keys. Instead it just enforces the shape: every key and every id in every
// list must look like a real ObjectId, lists are deduped and capped (a
// quick-links card isn't meant to become a second full accounts list), and
// an account can't link to itself. Malformed individual entries are
// dropped rather than rejecting the whole payload, same "best-effort clean,
// don't all-or-nothing reject" stance as sanitizeDashboardWidgets.
const MAX_QUICK_LINKS_PER_ACCOUNT = 20;
function sanitizeQuickAccountLinks(input) {
    const result = {};
    if (!input || typeof input !== 'object') return result;
    for (const [accountId, links] of Object.entries(input)) {
        if (!OBJECT_ID_RE.test(accountId) || !Array.isArray(links)) continue;
        const cleaned = [...new Set(links.filter(id => typeof id === 'string' && OBJECT_ID_RE.test(id) && id !== accountId))];
        result[accountId] = cleaned.slice(0, MAX_QUICK_LINKS_PER_ACCOUNT);
    }
    return result;
}

function sanitizeDashboard(input, existing) {
    const widgets = Array.isArray(input.widgets)
        ? sanitizeDashboardWidgets(input.widgets)
        : existing.widgets;
    const dateRangePreset = DASHBOARD_DATE_RANGES.includes(input.dateRangePreset)
        ? input.dateRangePreset
        : existing.dateRangePreset;
    const align = DASHBOARD_ALIGNS.includes(input.align) ? input.align : existing.align;
    return { widgets, dateRangePreset, align };
}

async function updatePreferences(req, res) {
    const user = await usersDb.findById(req.session.userId);
    if (!user) return res.status(404).json({ error: 'Not found' });

    const { homeDashboard, businessMode, timezone, registerSort, registerMask, registerColumns, registerColumnOrder, registerColumnWidths, upcomingSchedules, registerHistory, weeklyReportEmail, dashboard, badgeColors, notifyEmail, themeColors, quickAccountLinks, appBaseUrl } = req.body || {};
    if (['budget', 'accounts', 'dashboard'].includes(homeDashboard)) user.preferences.homeDashboard = homeDashboard;
    if (businessMode !== undefined) user.preferences.businessMode = !!businessMode;
    if (timezone !== undefined) {
        if (timezone && !isValidTimezone(timezone)) return res.status(400).json({ error: 'Unknown timezone' });
        user.preferences.timezone = timezone || null;
    }
    if (['newest', 'oldest', 'manual'].includes(registerSort)) user.preferences.registerSort = registerSort;
    if (registerMask) Object.assign(user.preferences.registerMask, registerMask);
    if (registerColumns) Object.assign(user.preferences.registerColumns, registerColumns);
    if (registerColumnOrder !== undefined) user.preferences.registerColumnOrder = sanitizeColumnOrder(registerColumnOrder, user.preferences.registerColumnOrder);
    if (registerColumnWidths !== undefined) user.preferences.registerColumnWidths = sanitizeColumnWidths(registerColumnWidths);
    if (upcomingSchedules) Object.assign(user.preferences.upcomingSchedules, upcomingSchedules);
    if (registerHistory) Object.assign(user.preferences.registerHistory, registerHistory);
    if (weeklyReportEmail !== undefined) user.preferences.weeklyReportEmail = !!weeklyReportEmail;
    if (appBaseUrl !== undefined) {
        const cleaned = appUrl.normalize(appBaseUrl);
        if (cleaned === null) return res.status(400).json({ error: 'Link address must be a full web address like https://budget.example.com' });
        user.preferences.appBaseUrl = cleaned || null;
    }
    if (dashboard) user.preferences.dashboard = sanitizeDashboard(dashboard, user.preferences.dashboard);
    if (badgeColors) user.preferences.badgeColors = sanitizeBadgeColors(badgeColors, user.preferences.badgeColors);
    // Merged key-by-key (not replaced wholesale) — a save from one
    // account's page only ever sends that one account's key, and a
    // wholesale replace would silently wipe every other account's saved
    // quick links.
    if (quickAccountLinks) Object.assign(user.preferences.quickAccountLinks, sanitizeQuickAccountLinks(quickAccountLinks));
    // notifyEmail lives directly on the user doc (see models/user.js), not
    // under preferences, but is accepted here too so the My Account page's
    // notification-settings card can save it independent of the SMTP
    // card's fields (see controllers/accountController.js for those) — it
    // shouldn't require a valid mail server to already be configured.
    if (notifyEmail !== undefined) {
        const notifyProblem = checkEmail(typeof notifyEmail === 'string' ? notifyEmail : '', { required: false });
        if (notifyProblem) return res.status(400).json({ error: notifyProblem });
        user.notifyEmail = String(notifyEmail).toLowerCase().trim() || null;
    }
    if (themeColors) {
        if (themeColors.light) user.themeColors.light = sanitizeThemeColorGroup(themeColors.light, user.themeColors.light);
        if (themeColors.dark) user.themeColors.dark = sanitizeThemeColorGroup(themeColors.dark, user.themeColors.dark);
        user.markModified('themeColors');
    }
    // Mutating a nested schema object's properties directly (rather than
    // replacing it wholesale) doesn't always get picked up by Mongoose's
    // change tracking — belt-and-suspenders so the save below actually persists it.
    user.markModified('preferences');
    await user.save();

    // Denormalized copy in the session (see establishSession) needs
    // refreshing too, or a theme-color change wouldn't actually render
    // until the next login.
    req.session.themeColors = user.themeColors;
    req.session.homeDashboard = user.preferences.homeDashboard;
    req.session.businessMode = !!user.preferences.businessMode;
    req.session.timezone = user.preferences.timezone || null;
    req.session.save((err) => {
        if (err) logger.error('Session save error: ' + err.message);
        res.json({
            homeDashboard: user.preferences.homeDashboard,
            businessMode: !!user.preferences.businessMode,
            registerSort: user.preferences.registerSort,
            registerMask: user.preferences.registerMask,
            registerColumns: user.preferences.registerColumns,
            registerColumnOrder: user.preferences.registerColumnOrder,
            registerColumnWidths: user.preferences.registerColumnWidths || {},
            upcomingSchedules: user.preferences.upcomingSchedules,
            registerHistory: user.preferences.registerHistory,
            weeklyReportEmail: user.preferences.weeklyReportEmail,
            dashboard: user.preferences.dashboard,
            badgeColors: user.preferences.badgeColors,
            quickAccountLinks: user.preferences.quickAccountLinks,
            notifyEmail: user.notifyEmail,
            themeColors: user.themeColors
        });
    });
}

module.exports = {
    signup, login, loginLdap, ldapStatus,
    forgotPassword, checkResetToken, resetPassword,
    logout, me, getPreferences, updatePreferences,
    // Exported for controllers/demoController.js, which needs to log a
    // freshly-created demo user straight in without going through signup's
    // validation (a demo account has no user-supplied email/password).
    establishSession, regenerateSession
};
