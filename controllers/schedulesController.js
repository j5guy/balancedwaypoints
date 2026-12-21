const schedules = require('../services/database/schedules');
const transactionsDb = require('../services/database/transactions');
const projectsDb = require('../services/database/projects');
const refs = require('../services/database/refs');
const accountShares = require('../services/database/accountShares');
const { resolveActingOwner } = require('../services/authz/actingOwner');
const { FREQUENCY_UNITS } = require('../models/schedule');
const { projectSchedule, advanceNextDatePastPosted, hasEnded } = require('../services/schedules/occurrenceProjection');
const { resolve: resolveOverride, resolvedDate, effectiveOccurrence } = require('../services/schedules/occurrenceOverrides');
const { firstOccurrenceOnOrAfter, MAX_OCCURRENCE_COUNT } = require('../services/schedules/nextOccurrence');
const { LIMITS, firstProblem, checkInt, checkDate, checkText } = require('../utils/validate');
const { todayInZone, toCalendarDate } = require('../utils/timezone');
const timezoneSettings = require('../services/settings/timezone');
const usersDb = require('../services/database/users');
const { splitTotalProblem, occurrenceSplitProblem } = require('../services/schedules/splitTotals');

// The only ordinals accepted for an 'ordinalWeekday' schedule (see
// models/schedule.js) — 1st through 4th, or -1 for "last", matching the
// same fixed set every calendar app's "monthly on the Nth weekday" picker
// offers (a "5th" isn't offered since most months don't have one).
const ORDINAL_WEEKDAY_VALUES = [1, 2, 3, 4, -1];

// A schedule's frequency.kind that isn't 'interval' — both are calendar-
// based (a specific spot in every month) rather than a fixed step, and
// both need their nextDate SNAPPED onto the rule rather than trusted
// as-is — see resolveFrequency's callers in create()/update() below.
const CALENDAR_BASED_KINDS = ['ordinalWeekday', 'dayOfMonth'];

// The most an 'interval' schedule may step by, per unit (a century either way).
const { MAX_INTERVAL } = require('../models/schedule');

// Validates and normalizes a request body's `frequency` into the exact
// shape models/schedule.js expects, returning { error } on anything
// malformed or { frequency } on success. Centralized here since create()
// and update() both need identical validation — previously just a single
// `unit` enum check inline in each, now enough logic (three full recurrence
// shapes) to warrant its own function.
function resolveFrequency(input) {
    if (input && input.kind === 'ordinalWeekday') {
        const weekday = Number(input.weekday);
        if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) {
            return { error: 'weekday must be 0 (Sunday) through 6 (Saturday)' };
        }
        if (!Array.isArray(input.ordinals) || input.ordinals.length === 0) {
            return { error: 'ordinals must be a non-empty array' };
        }
        const ordinals = input.ordinals.map(Number);
        if (!ordinals.every((o) => ORDINAL_WEEKDAY_VALUES.includes(o))) {
            return { error: 'ordinals must each be 1, 2, 3, 4, or -1 (last)' };
        }
        return { frequency: { kind: 'ordinalWeekday', weekday, ordinals: [...new Set(ordinals)].sort((a, b) => a - b), unit: 'months', interval: 1 } };
    }
    if (input && input.kind === 'dayOfMonth') {
        const day = Number(input.day);
        if (!Number.isInteger(day) || day === 0 || day < -1 || day > 31) {
            return { error: 'day must be 1-31, or -1 for the last day of the month' };
        }
        return { frequency: { kind: 'dayOfMonth', day, unit: 'months', interval: 1 } };
    }
    const unit = (input && input.unit) || 'months';
    if (!FREQUENCY_UNITS.includes(unit)) return { error: 'Invalid frequency unit' };
    // A whole number within a sane range for the unit. Anything above zero used to pass, so 1e9 days, "Infinity" or
    // 1.5 weeks reached the date arithmetic: out-of-range dates became Invalid Date (the auto-enter job then failed on
    // that schedule at every run) and fractions were silently cut by the Date setters.
    const raw = input && input.interval !== undefined && input.interval !== null && input.interval !== '' ? input.interval : 1;
    const intervalProblem = checkInt('interval', raw, { min: 1, max: MAX_INTERVAL[unit] });
    if (intervalProblem) return { error: intervalProblem };
    return { frequency: { kind: 'interval', unit, interval: Number(raw) } };
}

// A transfer schedule stores one signed magnitude (the register signs it for whichever side it is viewed from), so an
// override's amount keeps the schedule's own sign here.
function nextAmountCents(schedule) {
    const next = effectiveOccurrence(schedule, schedule.nextDate);
    if (next.skip || next.amountCents === schedule.amountCents) return schedule.amountCents;
    return schedule.transferAccount ? Math.sign(schedule.amountCents || -1) * Math.abs(next.amountCents) : next.amountCents;
}

function serialize(schedule) {
    const now = new Date();
    const dueInDays = Math.ceil((schedule.nextDate - now) / (1000 * 60 * 60 * 24));
    return {
        id: schedule._id,
        name: schedule.name,
        account: schedule.account._id || schedule.account,
        payee: schedule.payee ? { id: schedule.payee._id, name: schedule.payee.name } : null,
        amountCents: schedule.amountCents,
        // What the NEXT occurrence will post. Differs from amountCents once "this and every occurrence after" was
        // used in the register, which stores an override rather than changing the schedule's own amount.
        nextAmountCents: nextAmountCents(schedule),
        category: schedule.category ? { id: schedule.category._id, name: schedule.category.name } : null,
        project: schedule.project && schedule.project._id ? { id: schedule.project._id, name: schedule.project.name } : null,
        splits: schedule.splits,
        tags: (schedule.tags || []).map(tag => tag._id ? { id: tag._id, name: tag.name } : tag),
        transferAccount: schedule.transferAccount ? { id: schedule.transferAccount._id || schedule.transferAccount, name: schedule.transferAccount.name } : null,
        autopay: !!schedule.autopay,
        autopayFromAccount: schedule.autopayFromAccount ? { id: schedule.autopayFromAccount._id || schedule.autopayFromAccount, name: schedule.autopayFromAccount.name } : null,
        frequency: schedule.frequency,
        nextDate: schedule.nextDate,
        endDate: schedule.endDate,
        autoEnter: schedule.autoEnter,
        oneOff: !!schedule.oneOff,
        reminderDaysBefore: schedule.reminderDaysBefore,
        active: schedule.active,
        pausedByClose: !!schedule.pausedByClose,
        notes: schedule.notes,
        // "Upcoming" is computed here, never stored — a schedule is due soon
        // once we're within its own reminder window of nextDate.
        dueSoon: schedule.active && dueInDays <= schedule.reminderDaysBefore,
        // See services/jobs/scheduleReminderEmailJob.js — emails everyone
        // with their own SMTP configured once this occurrence goes dueSoon.
        notifyByEmail: schedule.notifyByEmail
    };
}

// Every project the request points at (top level + each split line) must be
// one this owner has — same check as transactionsController.js.
async function projectsAreValid(ownerId, project, splits) {
    return projectsDb.allOwnedBy([project, ...(splits || []).map(s => s.project)], ownerId);
}

// Server-side shape checks before anything reaches the database layer: a capped name and notes (notes are
// stored encrypted, so the schema can't cap them), whole-number cents, and real dates.
function inputProblem(body) {
    const { name, amountCents, nextDate, endDate, notes, splits } = body || {};
    const splitProblems = [];
    if (splits !== undefined && splits !== null) {
        if (!Array.isArray(splits)) return 'splits must be a list';
        if (splits.length > 200) return 'A schedule can have at most 200 splits';
        for (const s of splits) splitProblems.push(checkInt('Split amount', s && s.amountCents));
    }
    return firstProblem(
        checkText('Name', name, { max: LIMITS.name }),
        checkInt('amountCents', amountCents, { required: false }),
        // A non-number used to be a 500 (CastError) and a huge one made the schedule "due soon" for ever.
        checkInt('reminderDaysBefore', body && body.reminderDaysBefore, { required: false, min: 0, max: 365 }),
        checkDate('nextDate', nextDate, { required: false }),
        checkDate('endDate', endDate, { required: false }),
        checkText('Notes', notes, { max: LIMITS.text }),
        ...splitProblems
    );
}

const validateSplits = splitTotalProblem;

// Every write below resolves access via the schedule's own `account` (not
// a flat req.session.userId match, or the `?for=` owner-switcher other
// management controllers use) — schedules stay account-scoped even though
// Categories/Payees/Tags/Rules go owner-wide once any readwrite share
// exists. See services/database/accountShares.js's resolveAccountAccess
// and the Phase 2 plan's access-tiers table. Mirrors
// controllers/transactionsController.js's requireAccountAccess.
async function requireAccountAccess(req, res, accountId, { write = false } = {}) {
    if (!accountId) {
        res.status(400).json({ error: 'account is required' });
        return null;
    }
    const access = await accountShares.resolveAccountAccess(accountId, req.session.userId);
    if (!access) {
        res.status(404).json({ error: 'Not found' });
        return null;
    }
    if (write && access.role === 'readonly') {
        res.status(403).json({ error: 'You have read-only access to this account' });
        return null;
    }
    return access;
}

// Changing or deleting a stored schedule changes what it posts into every account it touches, so someone acting through
// a share needs write access to its transfer or autopay account as well. The owner is not asked: both are theirs, and
// they must be able to repair or delete a schedule whose other account is gone.
async function requireScheduleWriteAccess(req, res, schedule) {
    const access = await requireAccountAccess(req, res, schedule.account, { write: true });
    if (!access || String(access.ownerId) === String(req.session.userId)) return access;
    for (const accountId of [schedule.transferAccount, schedule.autopayFromAccount]) {
        if (accountId && !(await requireAccountAccess(req, res, accountId, { write: true }))) return null;
    }
    return access;
}

// The one list endpoint that isn't keyed to a single account, so it uses
// the `?for=<ownerId>` "Managing: [owner]" switcher instead — but unlike
// Categories/Payees/Tags/Rules (owner-wide once any readwrite share
// exists), schedules are additionally filtered down to just the accounts
// the acting user specifically holds readwrite on.
async function list(req, res) {
    const ctx = await resolveActingOwner(req, res);
    if (!ctx) return;
    let items = await schedules.list(ctx.ownerId);
    if (String(ctx.ownerId) !== String(req.session.userId)) {
        const writable = await accountShares.listWritableAccountIds(req.session.userId, ctx.ownerId);
        items = items.filter(s => writable.has(String((s.account && s.account._id) || s.account)));
    }
    res.json({ schedules: items.map(serialize) });
}

async function create(req, res) {
    const { name, account, payee, amountCents, category, project, splits, tags, transferAccount, autopay, autopayFromAccount, frequency, nextDate, endDate, autoEnter, oneOff, reminderDaysBefore, notes, notifyByEmail } = req.body || {};
    const access = await requireAccountAccess(req, res, account, { write: true });
    if (!access) return;
    if (!(await projectsAreValid(access.ownerId, project, splits))) return res.status(400).json({ error: 'Unknown project' });
    const unknownRefMessage = await refs.unknownRef(access.ownerId, { category, payee, tags, splits });
    if (unknownRefMessage) return res.status(400).json({ error: unknownRefMessage });
    if (!String(name || '').trim()) return res.status(400).json({ error: 'name is required' });
    if (amountCents === undefined) return res.status(400).json({ error: 'amountCents is required' });
    if (!nextDate) return res.status(400).json({ error: 'nextDate is required' });
    const badInput = inputProblem(req.body);
    if (badInput) return res.status(400).json({ error: badInput });
    const resolvedFrequency = resolveFrequency(frequency);
    if (resolvedFrequency.error) return res.status(400).json({ error: resolvedFrequency.error });

    // A transfer schedule (mirrors the register's own "this is a transfer"
    // toggle) needs write access to BOTH accounts, and both must belong to
    // the same owner — same rules as a one-off transfer
    // (transactionsController.js's createTransfer) and update()'s account-
    // move check below. It also isn't categorized: payee/category/splits
    // are cleared rather than trusted from the request.
    let categorization;
    let resolvedAutopayFromAccount = null;
    if (transferAccount) {
        if (String(transferAccount) === String(account)) {
            return res.status(400).json({ error: "Account and transfer account can't be the same" });
        }
        const transferAccess = await requireAccountAccess(req, res, transferAccount, { write: true });
        if (!transferAccess) return;
        if (String(transferAccess.ownerId) !== String(access.ownerId)) {
            return res.status(400).json({ error: "Can't transfer to an account with a different owner" });
        }
        categorization = { transferAccount, payee: null, category: null, project: null, splits: [], tags: [] };
        // transferAccount already fully describes both sides of the money
        // movement — autopayFromAccount would be redundant/contradictory,
        // so it's silently cleared here rather than trusted from the
        // request, same convention as payee/category/splits just above.
    } else {
        const splitError = validateSplits(amountCents, splits);
        if (splitError) return res.status(400).json({ error: splitError });
        categorization = {
            transferAccount: null,
            payee: payee || null,
            category: splits && splits.length ? null : (category || null),
            project: splits && splits.length ? null : (project || null),
            splits: splits || [],
            tags: tags || []
        };
        // Needs write access to the source account too, and same owner —
        // same rules as transferAccount just above.
        if (autopayFromAccount) {
            if (String(autopayFromAccount) === String(account)) {
                return res.status(400).json({ error: "Account and autopay source account can't be the same" });
            }
            const autopayAccess = await requireAccountAccess(req, res, autopayFromAccount, { write: true });
            if (!autopayAccess) return;
            if (String(autopayAccess.ownerId) !== String(access.ownerId)) {
                return res.status(400).json({ error: "Can't autopay from an account with a different owner" });
            }
            resolvedAutopayFromAccount = autopayFromAccount;
        }
    }

    // For a calendar-based schedule (ordinal-weekday or day-of-month),
    // `nextDate` from the client is really a "starting from" date, not
    // necessarily itself a valid occurrence (the date picker has no way to
    // only offer, say, 2nd-Wednesdays or month-end dates) — snap it forward
    // to the actual first matching date. Interval schedules keep whatever
    // date was picked, same as before this feature existed.
    const effectiveNextDate = CALENDAR_BASED_KINDS.includes(resolvedFrequency.frequency.kind)
        ? firstOccurrenceOnOrAfter(new Date(nextDate), resolvedFrequency.frequency)
        : nextDate;

    const schedule = await schedules.create({
        owner: access.ownerId,
        name: String(name).trim(), account,
        amountCents: Number(amountCents),
        ...categorization,
        autopay: !!autopay,
        autopayFromAccount: resolvedAutopayFromAccount,
        frequency: resolvedFrequency.frequency,
        nextDate: effectiveNextDate, endDate: endDate || null,
        autoEnter: !!autoEnter,
        oneOff: !!oneOff,
        reminderDaysBefore: reminderDaysBefore !== undefined ? Number(reminderDaysBefore) : 3,
        notes: notes || '',
        notifyByEmail: !!notifyByEmail
    });
    const populated = await schedules.findById(schedule._id, access.ownerId);
    res.status(201).json(serialize(populated));
}

async function update(req, res) {
    const existing = await schedules.findByIdRaw(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Not found' });
    // The accounts it has now; the ones this request moves it to are checked below
    const access = await requireScheduleWriteAccess(req, res, existing);
    if (!access) return;

    const { name, account, payee, amountCents, category, project, splits, tags, transferAccount, autopay, autopayFromAccount, frequency, nextDate, endDate, autoEnter, oneOff, reminderDaysBefore, active, notes, notifyByEmail } = req.body || {};
    const badInput = inputProblem(req.body);
    if (badInput) return res.status(400).json({ error: badInput });
    if (!(await projectsAreValid(access.ownerId, project, splits))) return res.status(400).json({ error: 'Unknown project' });
    const unknownRefMessage = await refs.unknownRef(access.ownerId, { category, payee, tags, splits });
    if (unknownRefMessage) return res.status(400).json({ error: unknownRefMessage });
    let resolvedFrequency = null;
    if (frequency !== undefined) {
        resolvedFrequency = resolveFrequency(frequency);
        if (resolvedFrequency.error) return res.status(400).json({ error: resolvedFrequency.error });
    }

    // Moving a schedule to a different account requires write access to
    // THAT account too, and — same reasoning as transactionsController's
    // account-move check — the target must belong to the SAME owner, since
    // the schedule's own `owner` field doesn't change here.
    if (account !== undefined && String(account) !== String(existing.account)) {
        const targetAccess = await requireAccountAccess(req, res, account, { write: true });
        if (!targetAccess) return;
        if (String(targetAccess.ownerId) !== String(access.ownerId)) {
            return res.status(400).json({ error: "Can't move a schedule to an account with a different owner" });
        }
    }

    const data = {};
    if (name !== undefined) data.name = String(name).trim();
    if (account !== undefined) data.account = account;
    if (amountCents !== undefined) data.amountCents = Number(amountCents);
    if (resolvedFrequency) data.frequency = resolvedFrequency.frequency;
    if (nextDate !== undefined) data.nextDate = nextDate;
    if (endDate !== undefined) data.endDate = endDate || null;
    if (autoEnter !== undefined) data.autoEnter = !!autoEnter;
    if (oneOff !== undefined) data.oneOff = !!oneOff;
    if (reminderDaysBefore !== undefined) data.reminderDaysBefore = Number(reminderDaysBefore);
    if (active !== undefined) data.active = !!active;
    if (notes !== undefined) data.notes = notes;
    if (notifyByEmail !== undefined) data.notifyByEmail = !!notifyByEmail;
    if (autopay !== undefined) data.autopay = !!autopay;

    // Same "nextDate is really just a starting point" snapping as create()
    // — only when this update actually touches frequency and/or nextDate,
    // and only for a calendar-based kind (an interval schedule's nextDate
    // has no "wrong" value to correct). Seeded from whichever of the two
    // this request is actually changing, falling back to the existing
    // stored value for whichever it isn't.
    const finalFrequency = resolvedFrequency ? resolvedFrequency.frequency : existing.frequency;
    if (finalFrequency && CALENDAR_BASED_KINDS.includes(finalFrequency.kind) && (resolvedFrequency || nextDate !== undefined)) {
        const seed = nextDate !== undefined ? nextDate : existing.nextDate;
        data.nextDate = firstOccurrenceOnOrAfter(new Date(seed), finalFrequency);
    }

    // The anchor day follows the next date when that changes. The form sends the date back with every save, and a
    // Feb 28 standing in for the 31st must not become the new anchor.
    if (finalFrequency && (resolvedFrequency || nextDate !== undefined)) {
        const stored = existing.frequency.toObject ? existing.frequency.toObject() : existing.frequency;
        const moved = nextDate !== undefined && new Date(nextDate).toISOString().slice(0, 10) !== new Date(existing.nextDate).toISOString().slice(0, 10);
        const sameKind = (stored.kind || 'interval') === 'interval' && ['months', 'years'].includes(stored.unit || 'months');
        let next = schedules.anchored(resolvedFrequency ? resolvedFrequency.frequency : stored, data.nextDate !== undefined ? data.nextDate : existing.nextDate);
        if (!moved && sameKind && stored.anchorDay && next.anchorDay) next = { ...next, anchorDay: stored.anchorDay };
        data.frequency = next;
    }

    // A schedule that ran out is switched off, and there is no control to switch it back on: an edit that gives it
    // dates again (a later or removed end date, say) does that.
    if (active === undefined && !existing.active && hasEnded(existing)) {
        const edited = {
            nextDate: data.nextDate !== undefined ? data.nextDate : existing.nextDate,
            endDate: data.endDate !== undefined ? data.endDate : existing.endDate,
            frequency: finalFrequency,
            occurrenceOverrides: existing.occurrenceOverrides
        };
        if (!hasEnded(edited)) data.active = true;
    }

    // Same mutual-exclusivity rule as create(), applied against whatever
    // the final account/transferAccount pair resolves to once this update
    // is applied — covers both "this request changes transferAccount" and
    // "this request moves account into conflict with an unchanged
    // transferAccount". Re-checks write access on the transfer side even
    // when it isn't changing this request, since a share could have been
    // revoked since the schedule was created.
    const finalAccount = account !== undefined ? account : existing.account;
    const finalTransferAccount = transferAccount !== undefined ? (transferAccount || null) : existing.transferAccount;
    if (finalTransferAccount) {
        if (String(finalTransferAccount) === String(finalAccount)) {
            return res.status(400).json({ error: "Account and transfer account can't be the same" });
        }
        const transferAccess = await requireAccountAccess(req, res, finalTransferAccount, { write: true });
        if (!transferAccess) return;
        if (String(transferAccess.ownerId) !== String(access.ownerId)) {
            return res.status(400).json({ error: "Can't transfer to an account with a different owner" });
        }
        if (transferAccount !== undefined) data.transferAccount = transferAccount;
        data.payee = null;
        data.category = null;
        data.project = null;
        data.splits = [];
        data.tags = [];
        // Silently cleared for the same reason as create()'s own comment —
        // transferAccount already fully describes the money movement.
        data.autopayFromAccount = null;
    } else {
        // The final amount and split lines (what this request sets, else what is stored) must still add up. Only when the request
        // touches one of them, so an unrelated edit (the auto-enter checkbox) of a schedule that was saved out of step earlier
        // isn't blocked. A request that changes only the amount used to leave the stored splits at the old total.
        if (amountCents !== undefined || splits !== undefined) {
            const splitError = validateSplits(
                amountCents !== undefined ? amountCents : existing.amountCents,
                splits !== undefined ? splits : existing.splits
            );
            if (splitError) return res.status(400).json({ error: splitError });
        }
        if (transferAccount !== undefined) data.transferAccount = null;
        if (payee !== undefined) data.payee = payee || null;
        if (splits !== undefined) { data.splits = splits; data.category = splits.length ? null : (category || null); }
        else if (category !== undefined) data.category = category || null;
        // Absent `project` leaves it alone (the form only sends it in business
        // mode); splitting clears it, each split line carries its own.
        if (splits !== undefined && splits.length) data.project = null;
        else if (project !== undefined) data.project = project || null;
        if (tags !== undefined) data.tags = tags;

        // Same resolution as create()'s own autopayFromAccount validation,
        // against the FINAL value (covers both "this request changes
        // autopayFromAccount" and re-validates an unchanged one in case its
        // share was revoked since).
        const finalAutopayFromAccount = autopayFromAccount !== undefined ? (autopayFromAccount || null) : existing.autopayFromAccount;
        if (finalAutopayFromAccount) {
            if (String(finalAutopayFromAccount) === String(finalAccount)) {
                return res.status(400).json({ error: "Account and autopay source account can't be the same" });
            }
            const autopayAccess = await requireAccountAccess(req, res, finalAutopayFromAccount, { write: true });
            if (!autopayAccess) return;
            if (String(autopayAccess.ownerId) !== String(access.ownerId)) {
                return res.status(400).json({ error: "Can't autopay from an account with a different owner" });
            }
            if (autopayFromAccount !== undefined) data.autopayFromAccount = autopayFromAccount;
        } else if (autopayFromAccount !== undefined) {
            data.autopayFromAccount = null;
        }
    }

    // Saving a schedule that closing an account paused turns it back on, once no account it uses is closed
    if (existing.pausedByClose && active === undefined) {
        const final = (key) => (data[key] !== undefined ? data[key] : existing[key]);
        if (!(await schedules.usesClosedAccount([final('account'), final('transferAccount'), final('autopayFromAccount')], access.ownerId))) {
            data.active = true;
            data.pausedByClose = false;
        }
    }

    const schedule = await schedules.update(req.params.id, data, access.ownerId);
    if (!schedule) return res.status(404).json({ error: 'Not found' });
    const populated = await schedules.findById(schedule._id, access.ownerId);
    res.json(serialize(populated));
}

async function remove(req, res) {
    const existing = await schedules.findByIdRaw(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Not found' });
    const access = await requireScheduleWriteAccess(req, res, existing);
    if (!access) return;
    await schedules.remove(req.params.id, access.ownerId);
    res.status(204).end();
}

// `viewingIncomingSide` is only meaningful for a transfer schedule — true
// when the account this projection was requested for is the schedule's
// `transferAccount` (the receiving side) rather than its `account` (the
// paying side). Determines which account shows as the counterparty and
// which way the arrow points; upcoming()'s caller has already normalized
// o.amountCents's sign to match.
function serializeOccurrence(o, viewingIncomingSide) {
    const schedule = o.schedule;
    let transferAccount = null;
    if (schedule.transferAccount) {
        // occurrenceOverrides can change amount/notes for one occurrence
        // but not which account a transfer schedule moves money to/from
        // (see models/schedule.js), so the counterparty is always read off
        // the base schedule, never an override.
        transferAccount = viewingIncomingSide
            ? { id: schedule.account._id || schedule.account, name: schedule.account.name, direction: 'in' }
            : { id: schedule.transferAccount._id || schedule.transferAccount, name: schedule.transferAccount.name, direction: 'out' };
    }
    return {
        date: o.displayDate,
        // The occurrence's natural calendar slot — distinct from `date`
        // once it's been moved off that slot — kept so the client can
        // still identify which slot a follow-up edit targets (see
        // setOccurrenceOverride below) without the previous edit's move
        // getting mistaken for the slot key itself.
        occurrenceDate: o.occurrenceDate,
        isDue: o.isDue,
        oneOff: !!schedule.oneOff,
        scheduleId: schedule._id,
        schedule: {
            id: schedule._id,
            name: schedule.name,
            payee: o.payee ? { id: o.payee._id, name: o.payee.name } : null,
            category: o.category ? { id: o.category._id, name: o.category.name } : null,
            project: o.project && o.project._id ? { id: o.project._id, name: o.project.name } : null,
            tags: (o.tags || []).map(tag => tag._id ? { id: tag._id, name: tag.name } : tag),
            transferAccount,
            notes: o.notes,
            amountCents: o.amountCents,
            splits: o.splits,
            autopay: !!schedule.autopay,
            autopayFromAccount: schedule.autopayFromAccount
                ? { id: schedule.autopayFromAccount._id || schedule.autopayFromAccount, name: schedule.autopayFromAccount.name }
                : null
        }
    };
}

// Every not-yet-posted occurrence, across every active schedule on an
// account, out to a cutoff date — powers the register's "upcoming" rows
// (see public/js/register.js). See services/schedules/occurrenceProjection.js.
async function upcoming(req, res) {
    const { account, cutoff } = req.query;
    const access = await requireAccountAccess(req, res, account);
    if (!access) return;
    let cutoffDate = cutoff ? new Date(cutoff) : new Date();
    const asOf = new Date();

    const scheduleDocs = await schedules.listActiveForAccount(account, access.ownerId);
    // One-off (future-dated register entry) schedules always show, even past
    // the caller's horizon — so the projection has to run out far enough to
    // reach them, or their projected balance would skip every recurring
    // occurrence in between. The client only DISPLAYS recurring ones inside
    // its own horizon (it still needs them here to keep balances right).
    for (const schedule of scheduleDocs) {
        if (schedule.oneOff && new Date(schedule.nextDate) > cutoffDate) cutoffDate = new Date(schedule.nextDate);
    }
    const occurrences = [];
    for (const schedule of scheduleDocs) {
        // projectSchedule normalizes a transfer schedule's amount sign for
        // whichever account this is (see occurrenceProjection.js) — this
        // just needs the same "which side" flag again for serializeOccurrence
        // to pick the right counterparty account/arrow direction to display.
        const projected = await projectSchedule(schedule, cutoffDate, asOf, account);
        const viewingIncomingSide = !!schedule.transferAccount &&
            String(schedule.transferAccount._id || schedule.transferAccount) === String(account);
        projected.forEach((o) => occurrences.push(serializeOccurrence(o, viewingIncomingSide)));
    }
    res.json({ occurrences });
}

// Editing (or deleting, via skip:true) one occurrence / "this and the next
// N" / "this and every one after" of a recurring schedule, without touching
// the base schedule's own fields (see
// services/schedules/occurrenceOverrides.js for how ranges are kept from
// overlapping as edits/deletes accumulate).
async function setOccurrenceOverride(req, res) {
    const existing = await schedules.findByIdRaw(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Not found' });
    const access = await requireScheduleWriteAccess(req, res, existing);
    if (!access) return;

    const { occurrenceDate, date, scope, count, skip, amountCents, category, project, payee, tags, notes, splits } = req.body || {};
    if (!(await projectsAreValid(access.ownerId, project, splits))) return res.status(400).json({ error: 'Unknown project' });
    const unknownRefMessage = await refs.unknownRef(access.ownerId, { category, payee, tags, splits });
    if (unknownRefMessage) return res.status(400).json({ error: unknownRefMessage });
    if (!occurrenceDate) return res.status(400).json({ error: 'occurrenceDate is required' });
    if (!['single', 'count', 'forever'].includes(scope)) return res.status(400).json({ error: 'scope must be "single", "count", or "forever"' });
    if (scope === 'count') {
        // A whole number from 1 up to the cap: Infinity, 1e9 or 2.5 used to pass "greater than zero" and then made the
        // override range calculation step the calendar that many times.
        const countProblem = checkInt('count', count, { min: 1, max: MAX_OCCURRENCE_COUNT });
        if (countProblem) return res.status(400).json({ error: countProblem });
    }

    const occurrenceCount = scope === 'single' ? 1 : scope === 'count' ? Number(count) : null;
    // `date` moves the occurrence off its natural calendar slot — omitted
    // (or equal to occurrenceDate) means "leave it where it is", so this
    // only ever stores an actual delta, matching every existing override
    // created before this field existed (see models/schedule.js's own
    // comment on it).
    const movedDate = date && new Date(date).getTime() !== new Date(occurrenceDate).getTime() ? new Date(date) : null;
    let entry;
    if (skip) {
        entry = { occurrenceDate: new Date(occurrenceDate), occurrenceCount, skip: true };
    } else {
        if (amountCents === undefined || amountCents === null) return res.status(400).json({ error: 'amountCents is required' });
        const splitError = validateSplits(amountCents, splits);
        if (splitError) return res.status(400).json({ error: splitError });
        entry = {
            occurrenceDate: new Date(occurrenceDate),
            occurrenceCount,
            skip: false,
            date: movedDate,
            amountCents: Number(amountCents),
            category: splits && splits.length ? null : (category || null),
            // The register's occurrence dialog has no project field, so an
            // absent one keeps whatever this occurrence would have posted with
            // (its current override, else the schedule's own) instead of
            // silently dropping it.
            project: splits && splits.length ? null : (project !== undefined
                ? (project || null)
                : ((resolveOverride(existing.occurrenceOverrides, new Date(occurrenceDate), existing.frequency) || existing).project || null)),
            payee: payee || null,
            tags: tags || [],
            notes: notes || '',
            splits: splits || []
        };
    }
    const schedule = await schedules.setOccurrenceOverride(req.params.id, entry, access.ownerId);
    if (!schedule) return res.status(404).json({ error: 'Not found' });
    res.json(serialize(schedule));
}

// Converts a projected (not-yet-posted) occurrence into a real Transaction,
// dated today / on its own scheduled date / on a custom date — then
// advances the schedule's nextDate past it (and any other occurrences that
// are now posted), same as the auto-enter cron does for autoEnter schedules.
async function postOccurrence(req, res) {
    const { occurrenceDate, postTo, customDate } = req.body || {};
    if (!occurrenceDate) return res.status(400).json({ error: 'occurrenceDate is required' });
    if (!['today', 'scheduled', 'custom'].includes(postTo)) return res.status(400).json({ error: 'postTo must be "today", "scheduled", or "custom"' });
    if (postTo === 'custom' && !customDate) return res.status(400).json({ error: 'customDate is required when postTo is "custom"' });

    const schedule = await schedules.findByIdRaw(req.params.id);
    if (!schedule) return res.status(404).json({ error: 'Not found' });
    const access = await requireAccountAccess(req, res, schedule.account, { write: true });
    if (!access) return;
    // A transfer schedule needs write access to BOTH sides to post, same as
    // creating a one-off transfer directly would (transactionsController.js's
    // createTransfer) — otherwise a readwrite share on just the "from" side
    // could be used as a backdoor into an account you don't have access to.
    if (schedule.transferAccount) {
        const transferAccess = await requireAccountAccess(req, res, schedule.transferAccount, { write: true });
        if (!transferAccess) return;
    } else if (schedule.autopay && schedule.autopayFromAccount) {
        // Same reasoning as the transfer branch above — posting needs write
        // access to both accounts, or a readwrite share on just the billed
        // side could be used as a backdoor into the draft account.
        const autopayAccess = await requireAccountAccess(req, res, schedule.autopayFromAccount, { write: true });
        if (!autopayAccess) return;
    }

    const occDate = new Date(occurrenceDate);
    const override = resolveOverride(schedule.occurrenceOverrides, occDate, schedule.frequency);
    const fields = override || schedule;
    // Posting split lines that don't add up to the amount would skew the budget and reports from then on.
    if (!schedule.transferAccount && occurrenceSplitProblem(fields)) {
        return res.status(400).json({ error: 'This occurrence\'s split lines don\'t add up to its amount. Edit the schedule (or this occurrence) so they do, then post it.' });
    }
    // Posted dates are calendar days (UTC midnight), not instants: `today` is the poster's own today.
    let postDate;
    if (postTo === 'today') {
        const poster = await usersDb.findById(req.session.userId);
        postDate = todayInZone(timezoneSettings.resolveTimezone(poster && poster.preferences && poster.preferences.timezone));
    } else if (postTo === 'scheduled') {
        postDate = resolvedDate(override, occDate);
    } else {
        postDate = toCalendarDate(customDate);
        if (!postDate) return res.status(400).json({ error: 'customDate must be a valid date' });
    }

    let txn;
    try {
    if (schedule.transferAccount) {
        const { outgoing } = await transactionsDb.createTransfer({
            owner: access.ownerId,
            fromAccount: schedule.account,
            toAccount: schedule.transferAccount,
            date: postDate,
            amountCents: fields.amountCents,
            notes: fields.notes,
            schedule: schedule._id,
            scheduleOccurrenceDate: occDate
        });
        txn = outgoing;
    } else if (schedule.autopay && schedule.autopayFromAccount) {
        const { bill } = await transactionsDb.createAutopayOccurrence({
            owner: access.ownerId,
            account: schedule.account,
            autopayFromAccount: schedule.autopayFromAccount,
            date: postDate,
            amountCents: fields.amountCents,
            payee: fields.payee,
            category: fields.category,
            project: fields.project,
            splits: fields.splits,
            tags: fields.tags,
            notes: fields.notes,
            schedule: schedule._id,
            scheduleOccurrenceDate: occDate
        });
        txn = bill;
    } else {
        txn = await transactionsDb.create({
            owner: access.ownerId,
            account: schedule.account,
            date: postDate,
            payee: fields.payee,
            amountCents: fields.amountCents,
            category: fields.category,
            project: fields.project,
            splits: fields.splits,
            tags: fields.tags || [],
            notes: fields.notes,
            schedule: schedule._id,
            scheduleOccurrenceDate: occDate,
            autopay: !!schedule.autopay
        });
    }
    } catch (err) {
        // Unique index on schedule + occurrence + account: already posted.
        if (err.code === 11000) return res.status(409).json({ error: 'This occurrence has already been posted' });
        throw err;
    }
    await advanceNextDatePastPosted(schedule);

    const populated = await transactionsDb.findById(txn._id, access.ownerId);
    res.status(201).json({
        id: populated._id,
        account: populated.account,
        date: populated.date,
        payee: populated.payee ? { id: populated.payee._id, name: populated.payee.name } : null,
        amountCents: populated.amountCents,
        category: populated.category ? { id: populated.category._id, name: populated.category.name } : null,
        tags: (populated.tags || []).map(tag => tag._id ? { id: tag._id, name: tag.name } : tag),
        transferAccount: populated.transferAccount || null,
        autopay: !!populated.autopay,
        notes: populated.notes
    });
}

module.exports = { list, create, update, remove, upcoming, setOccurrenceOverride, postOccurrence };
