const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

process.env.sessionSecret = process.env.sessionSecret || 'test-session-secret';

const Category = require('../models/category');
const CategoryGroup = require('../models/categoryGroup');
const controller = require('../controllers/categoriesController');
const { fakeRes } = require('./helpers');
const db = require('./dbHelpers');

// A category's group must be one of the owner's. Another household's group used to be accepted, which put the
// category under a heading the owner can't see and showed that group's name in the cleanup report.

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(db.reset);

async function world() {
    const owner = db.newOwner();
    const stranger = db.newOwner();
    const mine = await CategoryGroup.create({ owner, name: 'Bills' });
    const other = await CategoryGroup.create({ owner, name: 'Fun' });
    const theirs = await CategoryGroup.create({ owner: stranger, name: 'Secret group' });
    return { owner, mine, other, theirs };
}

const call = async (fn, owner, { params = {}, body = {} } = {}) => {
    const res = fakeRes();
    await fn({ params, body, query: {}, session: { userId: owner } }, res);
    return res;
};
const create = (owner, body) => call(controller.create, owner, { body });
const update = (owner, id, body) => call(controller.update, owner, { params: { id: String(id) }, body });

test('a category can be created in the owner\'s own group', async () => {
    const { owner, mine } = await world();
    const res = await create(owner, { name: 'Rent', group: String(mine._id) });
    assert.equal(res.statusCode, 201, JSON.stringify(res.body));
    assert.equal(String(res.body.group), String(mine._id));
});

test('creating a category in another household\'s group is refused and nothing is saved', async () => {
    const { owner, theirs } = await world();
    const res = await create(owner, { name: 'Rent', group: String(theirs._id) });
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.error, 'Unknown category group');
    assert.equal(await Category.countDocuments({}), 0);
});

test('a group that is not an ObjectId is a 400, not a server error', async () => {
    const { owner } = await world();
    for (const group of ['nope', 123, { $ne: null }, ['x']]) {
        const res = await create(owner, { name: 'Rent', group });
        assert.equal(res.statusCode, 400, JSON.stringify(group));
    }
});

test('moving a category into another household\'s group is refused and leaves it where it was', async () => {
    const { owner, mine, theirs } = await world();
    const made = await create(owner, { name: 'Rent', group: String(mine._id) });

    const res = await update(owner, made.body.id, { group: String(theirs._id) });

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.error, 'Unknown category group');
    assert.equal(String((await Category.findById(made.body.id)).group), String(mine._id));
});

test('updating with a malformed or empty group is a 400', async () => {
    const { owner, mine } = await world();
    const made = await create(owner, { name: 'Rent', group: String(mine._id) });
    for (const group of ['nope', 123, '', null, { $ne: null }]) {
        assert.equal((await update(owner, made.body.id, { group })).statusCode, 400, JSON.stringify(group));
    }
});

test('a category can still move between the owner\'s own groups, and an update without a group leaves it', async () => {
    const { owner, mine, other } = await world();
    const made = await create(owner, { name: 'Rent', group: String(mine._id) });

    const moved = await update(owner, made.body.id, { group: String(other._id) });
    assert.equal(moved.statusCode, 200, JSON.stringify(moved.body));
    assert.equal(String(moved.body.group), String(other._id));

    const renamed = await update(owner, made.body.id, { name: 'Housing' });
    assert.equal(String(renamed.body.group), String(other._id));
});

test('renaming a category to nothing is a 400', async () => {
    const { owner, mine } = await world();
    const made = await create(owner, { name: 'Rent', group: String(mine._id) });
    for (const name of ['', '   ']) {
        const res = await update(owner, made.body.id, { name });
        assert.equal(res.statusCode, 400, JSON.stringify(name));
        assert.equal(res.body.error, 'name is required');
    }
});
