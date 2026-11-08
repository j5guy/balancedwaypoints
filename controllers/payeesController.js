const payees = require('../services/database/payees');
const { resolveActingOwner } = require('../services/authz/actingOwner');
const refs = require('../services/database/refs');
const Category = require('../models/category');
const Account = require('../models/account');

function serialize(payee) {
    return {
        id: payee._id,
        name: payee.name,
        transferAccount: payee.transferAccount ? payee.transferAccount._id || payee.transferAccount : null,
        defaultCategory: payee.defaultCategory ? payee.defaultCategory._id || payee.defaultCategory : null,
        address: payee.address || '',
        phone: payee.phone || '',
        accountNumber: payee.accountNumber || ''
    };
}

async function list(req, res) {
    const ctx = await resolveActingOwner(req, res);
    if (!ctx) return;
    const items = await payees.list(ctx.ownerId);
    res.json({ payees: items.map(serialize) });
}
const { LIMITS, firstProblem, checkText } = require('../utils/validate');

// Payee fields are stored encrypted, so the schema can't cap them; cap them here.
const payeeProblem = (b) => firstProblem(
    checkText('Name', (b || {}).name, { max: LIMITS.name }),
    checkText('Address', (b || {}).address, { max: LIMITS.text }),
    checkText('Phone', (b || {}).phone, { max: LIMITS.name }),
    checkText('Account number', (b || {}).accountNumber, { max: LIMITS.name })
);

// The default category and transfer account saved on a payee must be this owner's own. Unchecked, a payee could point
// at another household's category or account (the register then filled its Category box from it and the save failed
// with "Unknown category"), and an id that isn't an ObjectId at all came back as a 500. Returns a message or null.
async function unknownRef(ownerId, { defaultCategory, transferAccount }) {
    if (!(await refs.allOwned(Category, [defaultCategory], ownerId))) return 'Unknown category';
    if (!(await refs.allOwned(Account, [transferAccount], ownerId))) return 'Unknown account';
    return null;
}

async function create(req, res) {
    const ctx = await resolveActingOwner(req, res, { write: true });
    if (!ctx) return;
    const name = String((req.body || {}).name || '').trim();
    if (!name) return res.status(400).json({ error: 'name is required' });
    const badInput = payeeProblem(req.body);
    if (badInput) return res.status(400).json({ error: badInput });
    const { transferAccount, defaultCategory, address, phone, accountNumber } = req.body || {};
    const badRef = await unknownRef(ctx.ownerId, { defaultCategory, transferAccount });
    if (badRef) return res.status(400).json({ error: badRef });

    try {
        const payee = await payees.create({
            owner: ctx.ownerId,
            name,
            transferAccount: transferAccount || null,
            defaultCategory: defaultCategory || null,
            address: address || '',
            phone: phone || '',
            accountNumber: accountNumber || ''
        });
        res.status(201).json(serialize(payee));
    } catch (err) {
        if (err.code === 11000) return res.status(409).json({ error: 'A payee with that name already exists' });
        throw err;
    }
}

async function update(req, res) {
    const ctx = await resolveActingOwner(req, res, { write: true });
    if (!ctx) return;
    const { name, transferAccount, defaultCategory, address, phone, accountNumber } = req.body || {};
    const badInput = payeeProblem(req.body);
    if (badInput) return res.status(400).json({ error: badInput });
    const badRef = await unknownRef(ctx.ownerId, { defaultCategory, transferAccount });
    if (badRef) return res.status(400).json({ error: badRef });
    const data = {};
    if (name !== undefined) {
        // Same rule as create(): a blank name would show as an empty row and take the one blank-name slot.
        data.name = String(name).trim();
        if (!data.name) return res.status(400).json({ error: 'name is required' });
    }
    if (transferAccount !== undefined) data.transferAccount = transferAccount || null;
    if (defaultCategory !== undefined) data.defaultCategory = defaultCategory || null;
    if (address !== undefined) data.address = address;
    if (phone !== undefined) data.phone = phone;
    if (accountNumber !== undefined) data.accountNumber = accountNumber;

    try {
        const payee = await payees.update(req.params.id, data, ctx.ownerId);
        if (!payee) return res.status(404).json({ error: 'Not found' });
        res.json(serialize(payee));
    } catch (err) {
        if (err.code === 11000) return res.status(409).json({ error: 'A payee with that name already exists' });
        throw err;
    }
}

async function remove(req, res) {
    const ctx = await resolveActingOwner(req, res, { write: true });
    if (!ctx) return;
    const payee = await payees.remove(req.params.id, ctx.ownerId);
    if (!payee) return res.status(409).json({ error: 'Payee is used by existing transactions or schedules and cannot be deleted' });
    res.status(204).end();
}

module.exports = { list, create, update, remove };
