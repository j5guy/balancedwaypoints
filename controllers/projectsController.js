const projects = require('../services/database/projects');
const { resolveActingOwner } = require('../services/authz/actingOwner');

const MAX_NAME_LENGTH = 60;

function serialize(project) {
    return { id: project._id, name: project.name, archived: project.archived };
}

function cleanName(body) {
    const name = String((body || {}).name || '').trim();
    if (!name) return { error: 'name is required' };
    if (name.length > MAX_NAME_LENGTH) return { error: `name must be ${MAX_NAME_LENGTH} characters or fewer` };
    return { name };
}

async function list(req, res) {
    const ctx = await resolveActingOwner(req, res);
    if (!ctx) return;
    const includeArchived = req.query.includeArchived === 'true';
    const items = await projects.list(ctx.ownerId, { includeArchived });
    res.json({ projects: items.map(serialize) });
}

async function create(req, res) {
    const ctx = await resolveActingOwner(req, res, { write: true });
    if (!ctx) return;
    const parsed = cleanName(req.body);
    if (parsed.error) return res.status(400).json({ error: parsed.error });

    try {
        const project = await projects.create({ owner: ctx.ownerId, name: parsed.name });
        res.status(201).json(serialize(project));
    } catch (err) {
        if (err.code === 11000) return res.status(409).json({ error: 'A project with that name already exists' });
        throw err;
    }
}

async function update(req, res) {
    const ctx = await resolveActingOwner(req, res, { write: true });
    if (!ctx) return;
    const data = {};
    if (req.body && req.body.name !== undefined) {
        const parsed = cleanName(req.body);
        if (parsed.error) return res.status(400).json({ error: parsed.error });
        data.name = parsed.name;
    }
    if (req.body && req.body.archived !== undefined) data.archived = !!req.body.archived;

    try {
        const project = await projects.update(req.params.id, data, ctx.ownerId);
        if (!project) return res.status(404).json({ error: 'Not found' });
        res.json(serialize(project));
    } catch (err) {
        if (err.code === 11000) return res.status(409).json({ error: 'A project with that name already exists' });
        throw err;
    }
}

async function remove(req, res) {
    const ctx = await resolveActingOwner(req, res, { write: true });
    if (!ctx) return;
    const project = await projects.remove(req.params.id, ctx.ownerId);
    if (!project) return res.status(404).json({ error: 'Not found' });
    res.status(204).end();
}

module.exports = { list, create, update, remove };
