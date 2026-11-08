const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

process.env.sessionSecret = process.env.sessionSecret || 'test-session-secret';

const Account = require('../models/account');
const Category = require('../models/category');
const Payee = require('../models/payee');
const controller = require('../controllers/payeesController');
const { fakeRes } = require('./helpers');
const db = require('./dbHelpers');

// A payee's default category and transfer account must be the owner's own, and a rename can't blank the name.

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(db.reset);

async function world() {
    const owner = db.newOwner();
    const stranger = db.newOwner();
    const mine = await Category.create({ owner, name: 'Food', group: new mongoose.Types.ObjectId() });
    const theirs = await Category.create({ owner: stranger, name: 'Secret', group: new mongoose.Types.ObjectId() });
    const myAccount = await Account.create({ owner, name: 'Checking' });
    const theirAccount = await Account.create({ owner: stranger, name: 'Theirs' });
    return { owner, mine, theirs, myAccount, theirAccount };
}

const call = async (fn, owner, { params = {}, body = {} } = {}) => {
    const res = fakeRes();
    await fn({ params, body, query: {}, session: { userId: owner } }, res);
    return res;
};
const create = (owner, body) => call(controller.create, owner, { body });
const update = (owner, id, body) => call(controller.update, owner, { params: { id: String(id) }, body });

test('a payee can use the owner\'s own category and account', async () => {
    const { owner, mine, myAccount } = await world();
    const res = await create(owner, { name: 'Shop', defaultCategory: String(mine._id), transferAccount: String(myAccount._id) });
    assert.equal(res.statusCode, 201, JSON.stringify(res.body));
    assert.equal(String(res.body.defaultCategory), String(mine._id));
});

test('a default category from another household is refused on create and update', async () => {
    const { owner, theirs } = await world();
    const made = await create(owner, { name: 'Shop', defaultCategory: String(theirs._id) });
    assert.equal(made.statusCode, 400);
    assert.equal(made.body.error, 'Unknown category');
    assert.equal(await Payee.countDocuments({}), 0);

    const ok = await create(owner, { name: 'Shop' });
    const changed = await update(owner, ok.body.id, { defaultCategory: String(theirs._id) });
    assert.equal(changed.statusCode, 400);
    assert.equal(changed.body.error, 'Unknown category');
    assert.equal((await Payee.findById(ok.body.id)).defaultCategory, null);
});

test('a transfer account from another household is refused on create and update', async () => {
    const { owner, theirAccount } = await world();
    const made = await create(owner, { name: 'Shop', transferAccount: String(theirAccount._id) });
    assert.equal(made.statusCode, 400);
    assert.equal(made.body.error, 'Unknown account');

    const ok = await create(owner, { name: 'Shop' });
    const changed = await update(owner, ok.body.id, { transferAccount: String(theirAccount._id) });
    assert.equal(changed.statusCode, 400);
    assert.equal(changed.body.error, 'Unknown account');
});

test('an id that is not an ObjectId is a 400, not a server error', async () => {
    const { owner } = await world();
    for (const bad of ['nope', 123, { $ne: null }, ['x']]) {
        const made = await create(owner, { name: 'Shop', defaultCategory: bad });
        assert.equal(made.statusCode, 400, JSON.stringify(bad));
        const madeAccount = await create(owner, { name: 'Shop', transferAccount: bad });
        assert.equal(madeAccount.statusCode, 400, JSON.stringify(bad));
    }
});

test('clearing the default category and account still works', async () => {
    const { owner, mine, myAccount } = await world();
    const made = await create(owner, { name: 'Shop', defaultCategory: String(mine._id), transferAccount: String(myAccount._id) });

    const res = await update(owner, made.body.id, { defaultCategory: null, transferAccount: '' });

    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    assert.equal(res.body.defaultCategory, null);
    assert.equal(res.body.transferAccount, null);
});

test('renaming a payee to nothing is refused', async () => {
    const { owner } = await world();
    const made = await create(owner, { name: 'Shop' });

    for (const name of ['', '   ']) {
        const res = await update(owner, made.body.id, { name });
        assert.equal(res.statusCode, 400, JSON.stringify(name));
        assert.equal(res.body.error, 'name is required');
    }
    assert.equal((await call(controller.list, owner)).body.payees[0].name, 'Shop');
});

test('a normal rename still works, and an update without a name leaves it alone', async () => {
    const { owner, mine } = await world();
    const made = await create(owner, { name: 'Shop' });

    const renamed = await update(owner, made.body.id, { name: '  Market  ' });
    assert.equal(renamed.body.name, 'Market');

    const other = await update(owner, made.body.id, { defaultCategory: String(mine._id) });
    assert.equal(other.statusCode, 200);
    assert.equal(other.body.name, 'Market');
});
