const rules = require('../services/database/rules');
const projectsDb = require('../services/database/projects');
const { CONDITION_FIELDS, CONDITION_OPERATORS, ACTION_TYPES } = require('../models/rule');
const { resolveActingOwner } = require('../services/authz/actingOwner');

function serialize(rule) {
    return {
        id: rule._id,
        name: rule.name,
        priority: rule.priority,
        stopProcessing: rule.stopProcessing,
        conditions: rule.conditions,
        actions: rule.actions,
        active: rule.active
    };
}

function validate({ conditions, actions }) {
    for (const c of conditions || []) {
        if (!CONDITION_FIELDS.includes(c.field)) return `Invalid condition field: ${c.field}`;
        if (!CONDITION_OPERATORS.includes(c.operator)) return `Invalid condition operator: ${c.operator}`;
    }
    for (const a of actions || []) {
        if (!ACTION_TYPES.includes(a.type)) return `Invalid action type: ${a.type}`;
    }
    return null;
}

// A setProject action must point at a project this owner has.
async function actionProjectsError(actions, ownerId) {
    const ids = (actions || []).filter(a => a.type === 'setProject').map(a => a.value);
    if (!ids.length) return null;
    return (await projectsDb.allOwnedBy(ids, ownerId)) ? null : 'Unknown project in a "set project" action';
}

async function list(req, res) {
    const ctx = await resolveActingOwner(req, res);
    if (!ctx) return;
    const items = await rules.list(ctx.ownerId);
    res.json({ rules: items.map(serialize) });
}

async function create(req, res) {
    const ctx = await resolveActingOwner(req, res, { write: true });
    if (!ctx) return;
    const { name, priority, stopProcessing, conditions, actions, active } = req.body || {};
    if (!String(name || '').trim()) return res.status(400).json({ error: 'name is required' });
    const error = validate({ conditions, actions }) || await actionProjectsError(actions, ctx.ownerId);
    if (error) return res.status(400).json({ error });

    const rule = await rules.create({
        owner: ctx.ownerId,
        name: String(name).trim(),
        priority: Number(priority) || 0,
        stopProcessing: !!stopProcessing,
        conditions: conditions || [],
        actions: actions || [],
        active: active !== false
    });
    res.status(201).json(serialize(rule));
}

async function update(req, res) {
    const ctx = await resolveActingOwner(req, res, { write: true });
    if (!ctx) return;
    const { name, priority, stopProcessing, conditions, actions, active } = req.body || {};
    const error = validate({ conditions, actions }) || await actionProjectsError(actions, ctx.ownerId);
    if (error) return res.status(400).json({ error });

    const data = {};
    if (name !== undefined) data.name = String(name).trim();
    if (priority !== undefined) data.priority = Number(priority) || 0;
    if (stopProcessing !== undefined) data.stopProcessing = !!stopProcessing;
    if (conditions !== undefined) data.conditions = conditions;
    if (actions !== undefined) data.actions = actions;
    if (active !== undefined) data.active = !!active;

    const rule = await rules.update(req.params.id, data, ctx.ownerId);
    if (!rule) return res.status(404).json({ error: 'Not found' });
    res.json(serialize(rule));
}

async function remove(req, res) {
    const ctx = await resolveActingOwner(req, res, { write: true });
    if (!ctx) return;
    const rule = await rules.remove(req.params.id, ctx.ownerId);
    if (!rule) return res.status(404).json({ error: 'Not found' });
    res.status(204).end();
}

module.exports = { list, create, update, remove };
