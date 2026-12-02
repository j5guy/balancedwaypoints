const planItems = require('../services/database/planItems');
const schedulesDb = require('../services/database/schedules');
const suggestions = require('../services/plan/suggestions');
const { resolveActingOwner } = require('../services/authz/actingOwner');
const { SECTIONS, FREQUENCIES } = require('../public/js/planMath');
const { LIMITS, checkText, checkInt, friendlyError } = require('../utils/validate');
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

async function list(req, res) {
    const ctx = await resolveActingOwner(req, res);
    if (!ctx) return;
    const items = await planItems.list(ctx.ownerId);

    const linked = items.filter((item) => item.sourceType === 'schedule');
    const current = new Map();
    if (linked.length) {
        (await schedulesDb.list(ctx.ownerId)).forEach((schedule) => {
            if (suggestions.isLive(schedule, new Date())) current.set(`schedule:${schedule._id}`, suggestions.fromSchedule(schedule));
        });
    }
    res.json({ items: items.map((item) => serialize(item, scheduleDrift(item, current.get(item.sourceKey)))) });
}

// What could be added, plus the suggestions turned down earlier (so they can be brought back).
async function listSuggestions(req, res) {
    const ctx = await resolveActingOwner(req, res);
    if (!ctx) return;
    const [items, dismissed, keys] = await Promise.all([
        planItems.list(ctx.ownerId), planItems.listDismissed(ctx.ownerId), planItems.sourceKeys(ctx.ownerId)
    ]);
    const found = await suggestions.build(ctx.ownerId, { keys, names: items.map((item) => item.name) });
    res.json({
        schedules: found.schedules.map(serializeSuggestion),
        register: found.register.map(serializeSuggestion),
        dismissed: dismissed.map((item) => ({ id: item._id, name: item.name, section: item.section }))
    });
}

async function create(req, res) {
    const ctx = await resolveActingOwner(req, res, { write: true });
    if (!ctx) return;
    const { error, fields } = readFields(req.body, { partial: false });
    if (error) return res.status(400).json({ error });
    const item = await planItems.create({ ...fields, owner: ctx.ownerId, sourceType: 'manual' });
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
async function suggestionsFor(ownerId, keys) {
    const [items, existingKeys] = await Promise.all([planItems.list(ownerId), planItems.sourceKeys(ownerId)]);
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
    const { error, keys } = readKeys(req.body);
    if (error) return res.status(400).json({ error });
    try {
        const chosen = await suggestionsFor(ctx.ownerId, keys);
        // Distinct sort orders keep them in the order they were suggested.
        const base = Date.now();
        const created = await planItems.insertMany(chosen.map((s, i) => ({
            owner: ctx.ownerId, section: s.section, name: s.name, amountCents: s.amountCents, frequency: s.frequency,
            sourceType: s.sourceType, sourceKey: s.sourceKey, sortOrder: base + i
        })));
        res.status(201).json({ items: created.map((item) => serialize(item)) });
    } catch (err) {
        logger.error(`Plan import failed: ${err.message}`);
        res.status(500).json({ error: friendlyError(err) });
    }
}

// "Not for me": remembered so the suggestion does not come back.
async function dismissSuggestions(req, res) {
    const ctx = await resolveActingOwner(req, res, { write: true });
    if (!ctx) return;
    const { error, keys } = readKeys(req.body);
    if (error) return res.status(400).json({ error });
    const chosen = await suggestionsFor(ctx.ownerId, keys);
    await planItems.insertMany(chosen.map((s) => ({
        owner: ctx.ownerId, section: s.section, name: s.name, amountCents: s.amountCents, frequency: s.frequency,
        sourceType: s.sourceType, sourceKey: s.sourceKey, dismissed: true
    })));
    res.status(204).end();
}

module.exports = { list, listSuggestions, create, update, remove, importSuggestions, dismissSuggestions, readFields, scheduleDrift };
