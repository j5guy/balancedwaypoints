const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
process.env.sessionSecret = process.env.sessionSecret || 'test-session-secret';

const Account = require('../models/account');
const Customer = require('../models/customer');
const Entity = require('../models/entity');
const Invoice = require('../models/invoice');
const Project = require('../models/project');
const projectsDb = require('../services/database/projects');
const controller = require('../controllers/entitiesController');
const { fakeRes } = require('./helpers');
const db = require('./dbHelpers');

// A business with invoices must not be deleted (the invoices would lose the issuer they were sent under, and a re-print would
// fall back to the person's own name), the same rule customers already have. Deleting a project clears it from invoice lines.

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(db.reset);

async function world() {
    const owner = db.newOwner();
    const entity = await Entity.create({ owner, name: 'Acme LLC', kind: 'business' });
    const account = await Account.create({ owner, name: 'Business checking', entity: entity._id });
    const customer = await Customer.create({ owner, name: 'Client' });
    const invoice = (extra = {}) => Invoice.create({ owner, entity: entity._id, customer: customer._id, number: `INV-${Math.random().toString(36).slice(2, 8)}`, issueDate: new Date('2026-03-01'), status: 'sent', ...extra });
    return { owner, entity, account, customer, invoice };
}

const remove = async (owner, id) => {
    const res = Object.assign(fakeRes(), { end() { return this; } });   // the 204 path ends without a body
    await controller.remove({ params: { id: String(id) }, session: { userId: owner } }, res);
    return res;
};

test('a business with invoices is not deleted: 409, and the invoice and the accounts keep it', async () => {
    const { owner, entity, account, invoice } = await world();
    const inv = await invoice();

    const res = await remove(owner, entity._id);

    assert.equal(res.statusCode, 409);
    assert.match(res.body.error, /Archive it/);
    assert.ok(await Entity.findById(entity._id));
    assert.equal(String((await Invoice.findById(inv._id)).entity), String(entity._id));
    assert.equal(String((await Account.findById(account._id)).entity), String(entity._id), 'its accounts stay assigned');
});

test('a draft or void invoice protects the business too', async () => {
    const { owner, entity, invoice } = await world();
    await invoice({ status: 'void' });

    assert.equal((await remove(owner, entity._id)).statusCode, 409);
});

test('an archived business with invoices still can\'t be deleted', async () => {
    const { owner, entity, invoice } = await world();
    await invoice();
    await Entity.updateOne({ _id: entity._id }, { archived: true });

    assert.equal((await remove(owner, entity._id)).statusCode, 409);
});

test('a business without invoices is deleted and its accounts become personal again', async () => {
    const { owner, entity, account } = await world();

    const res = await remove(owner, entity._id);

    assert.equal(res.statusCode, 204);
    assert.equal(await Entity.findById(entity._id), null);
    assert.equal((await Account.findById(account._id)).entity, null);
});

test('an unknown business is a 404', async () => {
    const { owner } = await world();
    assert.equal((await remove(owner, '000000000000000000000001')).statusCode, 404);
});

test('another owner\'s business is not reachable', async () => {
    const { entity } = await world();
    const stranger = db.newOwner();

    const res = await remove(stranger, entity._id);

    assert.equal(res.statusCode, 404);
    assert.ok(await Entity.findById(entity._id));
});

test('deleting a project clears it from invoice lines, only that one, only for its owner', async () => {
    const { owner, invoice } = await world();
    const stranger = db.newOwner();
    const doomed = await Project.create({ owner, name: 'Doomed' });
    const kept = await Project.create({ owner, name: 'Kept' });
    const inv = await invoice({ lines: [
        { quantity: 1, unitPriceCents: 1000, project: doomed._id },
        { quantity: 1, unitPriceCents: 2000, project: kept._id },
        { quantity: 1, unitPriceCents: 3000, project: doomed._id },
        { quantity: 1, unitPriceCents: 4000, project: null }
    ] });
    const theirCustomer = await Customer.create({ owner: stranger, name: 'Theirs' });
    const theirs = await Invoice.create({ owner: stranger, customer: theirCustomer._id, number: 'X-1', issueDate: new Date('2026-03-01'), lines: [{ quantity: 1, unitPriceCents: 500, project: doomed._id }] });

    await projectsDb.remove(doomed._id, owner);

    const lines = (await Invoice.findById(inv._id).lean()).lines;
    assert.deepEqual(lines.map((l) => (l.project ? String(l.project) : null)), [null, String(kept._id), null, null]);
    assert.equal(String((await Invoice.findById(theirs._id).lean()).lines[0].project), String(doomed._id), 'another owner\'s lines are not touched');
});
