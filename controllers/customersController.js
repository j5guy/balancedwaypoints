const customers = require('../services/database/customers');

const MAX_NAME_LENGTH = 80;
const MAX_FIELD_LENGTH = 500;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function serialize(c) {
    return { id: c._id, name: c.name, email: c.email, address: c.address, phone: c.phone, notes: c.notes, archived: c.archived };
}

// Shared by create and update: returns { data } with only the fields that were
// submitted and valid, or { error }.
function parse(body, { requireName }) {
    const data = {};
    const b = body || {};
    if (b.name !== undefined || requireName) {
        const name = String(b.name || '').trim();
        if (!name) return { error: 'name is required' };
        if (name.length > MAX_NAME_LENGTH) return { error: `name must be ${MAX_NAME_LENGTH} characters or fewer` };
        data.name = name;
    }
    for (const field of ['email', 'address', 'phone', 'notes']) {
        if (b[field] === undefined) continue;
        const value = String(b[field]).trim();
        if (value.length > MAX_FIELD_LENGTH) return { error: `${field} must be ${MAX_FIELD_LENGTH} characters or fewer` };
        if (field === 'email' && value && !EMAIL_RE.test(value)) return { error: 'email is not a valid address' };
        data[field] = value;
    }
    if (b.archived !== undefined) data.archived = !!b.archived;
    return { data };
}

// Customers belong to the caller (business books are not something a
// collaborator on a shared account manages).
async function list(req, res) {
    const items = await customers.list(req.session.userId);
    res.json({ customers: items.map(serialize) });
}

async function create(req, res) {
    const parsed = parse(req.body, { requireName: true });
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    try {
        const customer = await customers.create({ owner: req.session.userId, ...parsed.data });
        res.status(201).json(serialize(customer));
    } catch (err) {
        if (err.code === 11000) return res.status(409).json({ error: 'A customer with that name already exists' });
        throw err;
    }
}

async function update(req, res) {
    const parsed = parse(req.body, { requireName: false });
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    try {
        const customer = await customers.update(req.params.id, parsed.data, req.session.userId);
        if (!customer) return res.status(404).json({ error: 'Not found' });
        res.json(serialize(customer));
    } catch (err) {
        if (err.code === 11000) return res.status(409).json({ error: 'A customer with that name already exists' });
        throw err;
    }
}

async function remove(req, res) {
    const result = await customers.remove(req.params.id, req.session.userId);
    if (result === 'in-use') return res.status(409).json({ error: 'This customer has invoices. Archive it instead of deleting.' });
    if (!result) return res.status(404).json({ error: 'Not found' });
    res.status(204).end();
}

module.exports = { list, create, update, remove };
