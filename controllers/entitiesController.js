const entities = require('../services/database/entities');
const { ENTITY_KINDS } = require('../models/entity');

const MAX_NAME_LENGTH = 60;

function serialize(entity) {
    return { id: entity._id, name: entity.name, kind: entity.kind, archived: entity.archived };
}

// Entities are always the caller's own (no shared-account acting-owner
// lookup): business books are not something a collaborator manages.
async function list(req, res) {
    const items = await entities.list(req.session.userId);
    res.json({ entities: items.map(serialize) });
}

async function create(req, res) {
    const name = String((req.body || {}).name || '').trim();
    const kind = (req.body || {}).kind || 'business';
    if (!name) return res.status(400).json({ error: 'name is required' });
    if (name.length > MAX_NAME_LENGTH) return res.status(400).json({ error: `name must be ${MAX_NAME_LENGTH} characters or fewer` });
    if (!ENTITY_KINDS.includes(kind)) return res.status(400).json({ error: 'Invalid kind' });

    try {
        const entity = await entities.create({ owner: req.session.userId, name, kind });
        res.status(201).json(serialize(entity));
    } catch (err) {
        if (err.code === 11000) return res.status(409).json({ error: 'An entity with that name already exists' });
        throw err;
    }
}

async function update(req, res) {
    const { name, kind, archived } = req.body || {};
    const data = {};
    if (name !== undefined) {
        const trimmed = String(name).trim();
        if (!trimmed) return res.status(400).json({ error: 'name is required' });
        if (trimmed.length > MAX_NAME_LENGTH) return res.status(400).json({ error: `name must be ${MAX_NAME_LENGTH} characters or fewer` });
        data.name = trimmed;
    }
    if (kind !== undefined) {
        if (!ENTITY_KINDS.includes(kind)) return res.status(400).json({ error: 'Invalid kind' });
        data.kind = kind;
    }
    if (archived !== undefined) data.archived = !!archived;

    try {
        const entity = await entities.update(req.params.id, data, req.session.userId);
        if (!entity) return res.status(404).json({ error: 'Not found' });
        res.json(serialize(entity));
    } catch (err) {
        if (err.code === 11000) return res.status(409).json({ error: 'An entity with that name already exists' });
        throw err;
    }
}

async function remove(req, res) {
    const entity = await entities.remove(req.params.id, req.session.userId);
    if (entity === 'in-use') return res.status(409).json({ error: 'This business has invoices. Archive it instead of deleting.' });
    if (!entity) return res.status(404).json({ error: 'Not found' });
    res.status(204).end();
}

module.exports = { list, create, update, remove };
