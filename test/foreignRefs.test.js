const test = require('node:test');
const assert = require('node:assert/strict');
const Category = require('../models/category');
const Payee = require('../models/payee');
const Tag = require('../models/tag');
const transactions = require('../services/database/transactions');
const projectsDb = require('../services/database/projects');
const accountShares = require('../services/database/accountShares');
const refs = require('../services/database/refs');
const controller = require('../controllers/transactionsController');
const { fakeRes, stub } = require('./helpers');

// A category, payee or tag id from a request must belong to the account's owner; another household's id is a 400.

const OWNER = 'owner-1';
const MINE = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const FOREIGN = 'bbbbbbbbbbbbbbbbbbbbbbbb';

// Each collection "contains" only the ids listed for it, all owned by OWNER.
function world(t, { categories = [MINE], payees = [MINE], tags = [MINE] } = {}) {
    const count = (owned) => ({ owner, _id }) => ({
        exec: async () => (owner === OWNER ? _id.$in.filter((id) => owned.includes(id)).length : 0)
    });
    stub(t, Category, 'countDocuments', count(categories));
    stub(t, Payee, 'countDocuments', count(payees));
    stub(t, Tag, 'countDocuments', count(tags));
    stub(t, projectsDb, 'allOwnedBy', async () => true);
    stub(t, accountShares, 'resolveAccountAccess', async () => ({ role: 'owner', ownerId: OWNER }));
    const created = [];
    stub(t, transactions, 'create', async (data) => { created.push(data); return { _id: 't1', ...data }; });
    stub(t, transactions, 'findById', async (id) => ({ _id: id }));
    return created;
}

const create = async (extra) => {
    const res = fakeRes();
    await controller.create({
        body: { account: 'acct-1', date: '2026-03-10', amountCents: -500, ...extra },
        session: { userId: OWNER }
    }, res);
    return res;
};

test('another household\'s category, payee or tag id is refused with a 400', async (t) => {
    const created = world(t);
    const foreignCategory = await create({ category: FOREIGN });
    assert.equal(foreignCategory.statusCode, 400);
    assert.equal(foreignCategory.body.error, 'Unknown category');
    assert.equal((await create({ payee: FOREIGN })).body.error, 'Unknown payee');
    assert.equal((await create({ tags: [MINE, FOREIGN] })).body.error, 'Unknown tag');
    assert.equal(created.length, 0);
});

test('a foreign category on a split line is refused too', async (t) => {
    const created = world(t);
    const res = await create({ splits: [{ category: FOREIGN, amountCents: -500 }] });
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.error, 'Unknown category');
    assert.equal(created.length, 0);
});

test('a malformed id is refused instead of crashing', async (t) => {
    world(t);
    assert.equal((await create({ category: 'not-an-id' })).body.error, 'Unknown category');
});

test('the owner\'s own category, payee and tag are accepted', async (t) => {
    const created = world(t);
    const res = await create({ category: MINE, payee: MINE, tags: [MINE] });
    assert.equal(res.statusCode, 201);
    assert.equal(created.length, 1);
});

test('refs.unknownRef accepts nothing set, and a repeated id counts once', async (t) => {
    world(t);
    assert.equal(await refs.unknownRef(OWNER, {}), null);
    assert.equal(await refs.unknownRef(OWNER, { tags: [MINE, MINE] }), null);
});
