const rules = require('../services/database/rules');
const projectsDb = require('../services/database/projects');
const refs = require('../services/database/refs');
const Category = require('../models/category');
const { MAX_NAME_LENGTH: MAX_TAG_NAME_LENGTH } = require('../models/tag');
const { CONDITION_FIELDS, CONDITION_OPERATORS, ACTION_TYPES } = require('../models/rule');
const { resolveActingOwner } = require('../services/authz/actingOwner');
const { LIMITS, checkText } = require('../utils/validate');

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

const MAX_RULE_PARTS = 20;
const MAX_RULE_VALUE = 500;

function validate({ conditions, actions, name }) {
    const nameProblem = checkText('Name', name, { max: LIMITS.name });
    if (nameProblem) return nameProblem;
    for (const [label, list] of [['conditions', conditions], ['actions', actions]]) {
        if (list === undefined || list === null) continue;
        if (!Array.isArray(list) || list.length > MAX_RULE_PARTS) return `A rule can have at most ${MAX_RULE_PARTS} ${label}`;
        for (const part of list) {
            if (!part || typeof part !== 'object') return `Every one of the rule's ${label} must be an object`;
            const valueProblem = checkText('A rule value', part.value === undefined || part.value === null ? '' : String(part.value), { max: MAX_RULE_VALUE });
            if (valueProblem) return valueProblem;
        }
    }
    for (const c of conditions || []) {
        if (!CONDITION_FIELDS.includes(c.field)) return `Invalid condition field: ${c.field}`;
        if (!CONDITION_OPERATORS.includes(c.operator)) return `Invalid condition operator: ${c.operator}`;
    }
    for (const a of actions || []) {
        if (!ACTION_TYPES.includes(a.type)) return `Invalid action type: ${a.type}`;
        // A rule's "Add tag" creates the tag when the rule matches. A value over the Tags page's limit (the model allowed 500
        // characters here) made that creation fail every time, and in the bank syncs the failure cost the whole transaction.
        if (a.type === 'addTag') {
            const tagName = String(a.value === undefined || a.value === null ? '' : a.value).trim();
            if (!tagName) return 'Enter a tag name in an "add tag" action';
            if (tagName.length > MAX_TAG_NAME_LENGTH) return `A tag name in an "add tag" action must be ${MAX_TAG_NAME_LENGTH} characters or fewer`;
        }
    }
    return null;
}

// A setProject action must point at a project this owner has, and a setCategory action at one of their categories.
// The value is a free string in the schema, so without this a rule could carry another household's category id (bank
// sync copied it onto every matching transaction) or text that is not an id at all (every matching row then failed).
async function actionProjectsError(actions, ownerId) {
    const categoryIds = (actions || []).filter(a => a.type === 'setCategory').map(a => a.value);
    if (categoryIds.some((id) => !id)) return 'Choose a category in a "set category" action';
    if (categoryIds.length && !(await refs.allOwned(Category, categoryIds, ownerId))) return 'Unknown category in a "set category" action';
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
    const error = validate({ conditions, actions, name }) || await actionProjectsError(actions, ctx.ownerId);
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
    const error = validate({ conditions, actions, name }) || await actionProjectsError(actions, ctx.ownerId);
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
