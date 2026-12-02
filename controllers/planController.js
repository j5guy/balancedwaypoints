const planItems = require('../services/database/planItems');
const plansDb = require('../services/database/plans');
const schedulesDb = require('../services/database/schedules');
const suggestions = require('../services/plan/suggestions');
const { planToCsv, plansToCsv } = require('../services/plan/csvExport');
const { resolveActingOwner } = require('../services/authz/actingOwner');
const { SECTIONS, FREQUENCIES } = require('../public/js/planMath');
const { LIMITS, checkText, checkInt, friendlyError, isObjectId } = require('../utils/validate');
const logger = require('../utils/logger');

// The most keys one import may name (every suggestion there could be, with room to spare).
const MAX_IMPORT = 500;

// When a plan line came from a schedule, what that schedule works out to today, so the page can point out that the line
// has drifted (and offer to take the schedule's figures). Null when the line matches or has no schedule.
function scheduleDrift(item, current) {
    if (item.sourceType !== 'schedule') return null;
    if (!current) return { missing: true };
    if (current.amountCents === item.amountCents && current.frequency === item.frequency && current.section === item.section) return null;
    return { amountCents: current.amountCents, frequency: current.frequency, section: current.section };
}

function serialize(item, drift = null) {
    return {
        id: item._id,
        section: item.section,
        name: item.name,
        amountCents: item.amountCents,
        frequency: item.frequency,
        included: item.included !== false,
        sourceType: item.sourceType,
        drift
    };
}

function serializeSuggestion(s) {
    return {
        sourceType: s.sourceType,
        sourceKey: s.sourceKey,
        name: s.name,
        section: s.section,
        amountCents: s.amountCents,
        frequency: s.frequency,
        variable: !!s.variable,
        basis: s.basis || null
    };
}

// Checks the fields of a create or an update. `partial` skips the ones the request left out. Returns { error } or
// { fields } holding only valid, normalized fields.
function readFields(body, { partial }) {
    const b = body || {};
    const fields = {};
    const missing = (key) => partial && b[key] === undefined;

    if (!missing('section')) {
        if (!SECTIONS.includes(b.section)) return { error: 'section must be income, transfer or expense' };
        fields.section = b.section;
    }
    if (!missing('name')) {
        const problem = checkText('Name', b.name, { max: LIMITS.name, required: true });
        if (problem) return { error: problem };
        fields.name = b.name.trim();
    }
    if (!missing('amountCents')) {
        const problem = checkInt('Amount', b.amountCents, { min: 0, max: LIMITS.cents });
        if (problem) return { error: problem };
        fields.amountCents = Number(b.amountCents);
    }
    if (!missing('frequency')) {
        if (!FREQUENCIES.includes(b.frequency)) return { error: 'frequency is not valid' };
        fields.frequency = b.frequency;
    }
    if (b.included !== undefined) {
        if (typeof b.included !== 'boolean') return { error: 'included must be true or false' };
        fields.included = b.included;
    }
    return { fields };
}

// The plan (tab) a request is about: `plan` in the query or body, or the first plan when it names none. Writes the error
// and returns null when it is not one of the owner's.
async function resolvePlan(req, res, ctx) {
    const plans = await plansDb.ensureDefault(ctx.ownerId);
    const wanted = (req.query && req.query.plan) || (req.body && req.body.plan);
    if (!wanted) return { plan: plans[0], plans };
    if (!isObjectId(String(wanted))) {
        res.status(400).json({ error: 'plan is not valid' });
        return null;
    }
    const plan = plans.find((p) => String(p._id) === String(wanted));
    if (!plan) {
        res.status(404).json({ error: 'Not found' });
        return null;
    }
    return { plan, plans };
}

// Every plan with its lines, for the tabs, the comparison and the report. Lines that came from a schedule carry what
// that schedule works out to today (`drift`).
async function list(req, res) {
    const ctx = await resolveActingOwner(req, res);
    if (!ctx) return;
    const plans = await plansDb.ensureDefault(ctx.ownerId);
    const items = await planItems.listAll(ctx.ownerId);

    const current = new Map();
    if (items.some((item) => item.sourceType === 'schedule')) {
        (await schedulesDb.list(ctx.ownerId)).forEach((schedule) => {
            if (suggestions.isLive(schedule, new Date())) current.set(`schedule:${schedule._id}`, suggestions.fromSchedule(schedule));
        });
    }
    res.json({
        plans: plans.map((plan) => ({
            id: plan._id,
            name: plan.name,
            items: items.filter((item) => String(item.plan) === String(plan._id))
                .map((item) => serialize(item, scheduleDrift(item, current.get(item.sourceKey))))
        }))
    });
}

// What could be added to a plan, plus the suggestions turned down earlier on it (so they can be brought back).
async function listSuggestions(req, res) {
    const ctx = await resolveActingOwner(req, res);
    if (!ctx) return;
    const found = await resolvePlan(req, res, ctx);
    if (!found) return;
    const planId = found.plan._id;
    const [items, dismissed, keys] = await Promise.all([
        planItems.list(ctx.ownerId, planId), planItems.listDismissed(ctx.ownerId, planId), planItems.sourceKeys(ctx.ownerId, planId)
    ]);
    const built = await suggestions.build(ctx.ownerId, { keys, names: items.map((item) => item.name) });
    res.json({
        schedules: built.schedules.map(serializeSuggestion),
        register: built.register.map(serializeSuggestion),
        dismissed: dismissed.map((item) => ({ id: item._id, name: item.name, section: item.section }))
    });
}

async function create(req, res) {
    const ctx = await resolveActingOwner(req, res, { write: true });
    if (!ctx) return;
    const found = await resolvePlan(req, res, ctx);
    if (!found) return;
    const { error, fields } = readFields(req.body, { partial: false });
    if (error) return res.status(400).json({ error });
    const item = await planItems.create({ ...fields, owner: ctx.ownerId, plan: found.plan._id, sourceType: 'manual' });
    res.status(201).json(serialize(item));
}

async function update(req, res) {
    const ctx = await resolveActingOwner(req, res, { write: true });
    if (!ctx) return;
    const { error, fields } = readFields(req.body, { partial: true });
    if (error) return res.status(400).json({ error });
    const item = await planItems.update(req.params.id, fields, ctx.ownerId);
    if (!item) return res.status(404).json({ error: 'Not found' });
    res.json(serialize(item));
}

async function remove(req, res) {
    const ctx = await resolveActingOwner(req, res, { write: true });
    if (!ctx) return;
    const item = await planItems.remove(req.params.id, ctx.ownerId);
    if (!item) return res.status(404).json({ error: 'Not found' });
    res.status(204).end();
}

// The suggestions whose keys the request names. Their name, amount and frequency are worked out here again rather than
// taken from the request, so a request can only ever add something the app itself would have suggested.
async function suggestionsFor(ownerId, planId, keys) {
    const [items, existingKeys] = await Promise.all([planItems.list(ownerId, planId), planItems.sourceKeys(ownerId, planId)]);
    const found = await suggestions.build(ownerId, { keys: existingKeys, names: items.map((item) => item.name) });
    const wanted = new Set(keys);
    return [...found.schedules, ...found.register].filter((s) => wanted.has(s.sourceKey));
}

function readKeys(body) {
    const keys = body && body.sourceKeys;
    if (!Array.isArray(keys) || keys.length === 0) return { error: 'sourceKeys must be a list of suggestions to add' };
    if (keys.length > MAX_IMPORT) return { error: `Add at most ${MAX_IMPORT} at a time` };
    if (!keys.every((key) => typeof key === 'string' && key.length <= 200)) return { error: 'sourceKeys must be text' };
    return { keys };
}

async function importSuggestions(req, res) {
    const ctx = await resolveActingOwner(req, res, { write: true });
    if (!ctx) return;
    const found = await resolvePlan(req, res, ctx);
    if (!found) return;
    const { error, keys } = readKeys(req.body);
    if (error) return res.status(400).json({ error });
    try {
        const chosen = await suggestionsFor(ctx.ownerId, found.plan._id, keys);
        // Distinct sort orders keep them in the order they were suggested.
        const base = Date.now();
        const created = await planItems.insertMany(chosen.map((s, i) => ({
            owner: ctx.ownerId, plan: found.plan._id, section: s.section, name: s.name, amountCents: s.amountCents, frequency: s.frequency,
            sourceType: s.sourceType, sourceKey: s.sourceKey, sortOrder: base + i
        })));
        res.status(201).json({ items: created.map((item) => serialize(item)) });
    } catch (err) {
        logger.error(`Plan import failed: ${err.message}`);
        res.status(500).json({ error: friendlyError(err) });
    }
}

// "Not for me": remembered so the suggestion does not come back on that plan.
async function dismissSuggestions(req, res) {
    const ctx = await resolveActingOwner(req, res, { write: true });
    if (!ctx) return;
    const found = await resolvePlan(req, res, ctx);
    if (!found) return;
    const { error, keys } = readKeys(req.body);
    if (error) return res.status(400).json({ error });
    const chosen = await suggestionsFor(ctx.ownerId, found.plan._id, keys);
    await planItems.insertMany(chosen.map((s) => ({
        owner: ctx.ownerId, plan: found.plan._id, section: s.section, name: s.name, amountCents: s.amountCents, frequency: s.frequency,
        sourceType: s.sourceType, sourceKey: s.sourceKey, dismissed: true
    })));
    res.status(204).end();
}

// ---- Plans (tabs) --------------------------------------------------------------------------------------------

const NAME_TAKEN = 'A plan with that name already exists';

function readPlanName(body) {
    const problem = checkText('Name', body && body.name, { max: LIMITS.name, required: true });
    return problem ? { error: problem } : { name: body.name.trim() };
}

// A new, empty plan, or (with `from`, the id of a plan) a copy of that plan.
async function createPlan(req, res) {
    const ctx = await resolveActingOwner(req, res, { write: true });
    if (!ctx) return;
    const plans = await plansDb.ensureDefault(ctx.ownerId);
    const from = req.body && req.body.from;
    let source = null;
    if (from) {
        source = isObjectId(String(from)) ? plans.find((p) => String(p._id) === String(from)) : null;
        if (!source) return res.status(404).json({ error: 'Not found' });
    }

    let name;
    if (source && (req.body.name === undefined || req.body.name === '')) {
        name = plansDb.freeName(source.name, plans.map((p) => p.name));
    } else {
        const read = readPlanName(req.body);
        if (read.error) return res.status(400).json({ error: read.error });
        name = read.name;
    }

    try {
        const plan = source ? await plansDb.duplicate(ctx.ownerId, source, name) : await plansDb.create(ctx.ownerId, name);
        res.status(201).json({ id: plan._id, name: plan.name });
    } catch (err) {
        if (err.code === 11000) return res.status(409).json({ error: NAME_TAKEN });
        throw err;
    }
}

async function renamePlan(req, res) {
    const ctx = await resolveActingOwner(req, res, { write: true });
    if (!ctx) return;
    const { error, name } = readPlanName(req.body);
    if (error) return res.status(400).json({ error });
    try {
        const plan = await plansDb.rename(req.params.id, name, ctx.ownerId);
        if (!plan) return res.status(404).json({ error: 'Not found' });
        res.json({ id: plan._id, name: plan.name });
    } catch (err) {
        if (err.code === 11000) return res.status(409).json({ error: NAME_TAKEN });
        throw err;
    }
}

async function deletePlan(req, res) {
    const ctx = await resolveActingOwner(req, res, { write: true });
    if (!ctx) return;
    const result = await plansDb.remove(req.params.id, ctx.ownerId);
    if (result === 'last') return res.status(409).json({ error: 'Keep at least one plan. Rename it, or add another before deleting this one.' });
    if (!result) return res.status(404).json({ error: 'Not found' });
    res.status(204).end();
}

// ---- Export --------------------------------------------------------------------------------------------------

// A name made safe to put in a file name.
const fileSlug = (name) => String(name || '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'plan';

// One plan (`?plan=<id>`, the first plan when none is named) or every plan plus a comparison (`?plan=all`), as a CSV
// file (see services/plan/csvExport.js).
async function exportCsv(req, res) {
    const ctx = await resolveActingOwner(req, res);
    if (!ctx) return;
    const stamp = new Date().toISOString().slice(0, 10);
    let csv;
    let filename;

    if (req.query && req.query.plan === 'all') {
        const plans = await plansDb.ensureDefault(ctx.ownerId);
        const items = await planItems.listAll(ctx.ownerId);
        csv = plansToCsv(plans.map((plan) => ({ name: plan.name, items: items.filter((item) => String(item.plan) === String(plan._id)) })));
        filename = `balancedwaypoints-plans-${stamp}.csv`;
    } else {
        const found = await resolvePlan(req, res, ctx);
        if (!found) return;
        csv = planToCsv(await planItems.list(ctx.ownerId, found.plan._id), { name: found.plan.name });
        filename = `balancedwaypoints-plan-${fileSlug(found.plan.name)}-${stamp}.csv`;
    }
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${filename}"` });
    res.send(csv);
}

module.exports = {
    list, listSuggestions, create, update, remove, importSuggestions, dismissSuggestions,
    createPlan, renamePlan, deletePlan, exportCsv, readFields, scheduleDrift, fileSlug
};
