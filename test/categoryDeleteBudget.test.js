const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

process.env.sessionSecret = process.env.sessionSecret || 'test-session-secret';

const Account = require('../models/account');
const Category = require('../models/category');
const CategoryGroup = require('../models/categoryGroup');
const CategoryBudget = require('../models/categoryBudget');
const Transaction = require('../models/transaction');
const envelope = require('../services/budget/envelope');
const controller = require('../controllers/categoriesController');
const { fakeRes } = require('./helpers');
const db = require('./dbHelpers');

// Deleting a category and moving its transactions to another used to throw its assigned amounts away, so the
// replacement lost everything the old category had spent and Ready to Assign rose by everything it had been given,
// though no money had moved. Clean up categories' merge did it right; both flows must give the same budget.

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(db.reset);

const JAN = '2026-01';
const FEB = '2026-02';
const at = (iso) => new Date(iso);
const sum = (rows, pick) => rows.reduce((total, row) => total + pick(row), 0);

async function seed() {
    const owner = db.newOwner();
    const group = await CategoryGroup.create({ owner, name: 'Everyday' });
    const [groceries, food] = await Category.create([
        { owner, name: 'Groceries', group: group._id },
        { owner, name: 'Food', group: group._id }
    ]);
    const account = await Account.create({ owner, name: 'Checking', startingBalanceCents: 200000 });
    const tx = (date, amountCents, category) => ({ owner, account: account._id, date: at(date), amountCents, cleared: 'cleared', category: category._id });
    await Transaction.create([
        tx('2026-01-10T00:00:00.000Z', -48000, groceries),
        tx('2026-02-10T00:00:00.000Z', -9000, groceries),
        tx('2026-01-12T00:00:00.000Z', -3000, food)
    ]);
    const assign = (category, month, assignedCents) => CategoryBudget.create({ owner, category: category._id, month, assignedCents });
    await assign(groceries, JAN, 50000);
    await assign(groceries, FEB, 10000);
    await assign(food, JAN, 5000);   // the replacement has its own assignment in a month the old one also has
    return { owner, groceries, food };
}

const balances = (summary) => Object.fromEntries(summary.categories.map((c) => [c.category.name, c.balanceCents]));

async function remove(owner, id, body) {
    const res = Object.assign(fakeRes(), { end() { return this; } }); // the 204 path ends the response without a body
    await controller.remove({ params: { id: String(id) }, body, query: {}, session: { userId: owner } }, res);
    return res;
}

test('deleting a category into another leaves Ready to Assign and the total of balances unchanged, month by month', async () => {
    const { owner, groceries, food } = await seed();
    const before = {};
    for (const month of [JAN, FEB]) before[month] = await envelope.summary(month, owner);

    const res = await remove(owner, groceries._id, { reassignTo: String(food._id) });
    assert.equal(res.statusCode, 204);

    for (const month of [JAN, FEB]) {
        const after = await envelope.summary(month, owner);
        assert.equal(after.readyToAssignCents, before[month].readyToAssignCents, `Ready to Assign in ${month}`);
        assert.equal(sum(after.categories, (c) => c.balanceCents), sum(before[month].categories, (c) => c.balanceCents), `balances in ${month}`);
        const old = balances(before[month]);
        assert.equal(balances(after).Food, old.Food + old.Groceries, `Food holds both balances in ${month}`);
    }
});

test('the replacement\'s own assigned amount and the old one add up in a shared month', async () => {
    const { owner, groceries, food } = await seed();

    await remove(owner, groceries._id, { reassignTo: String(food._id) });

    const rows = await CategoryBudget.find({ owner, category: food._id }).sort({ month: 1 }).lean();
    assert.deepEqual(rows.map((r) => [r.month, r.assignedCents]), [[JAN, 55000], [FEB, 10000]]);
    assert.equal(await CategoryBudget.countDocuments({ owner, category: groceries._id }), 0);
    assert.equal(await Category.countDocuments({ _id: groceries._id }), 0);
});

test('the same delete through Clean up categories gives the same budget', async () => {
    const { owner, groceries, food } = await seed();
    const cleanup = require('../services/database/categoryCleanup');
    await cleanup.mergeCategories([groceries._id], food._id, owner);
    const merged = [await envelope.summary(JAN, owner), await envelope.summary(FEB, owner)];

    await db.reset();
    const again = await seed();
    await remove(again.owner, again.groceries._id, { reassignTo: String(again.food._id) });
    const deleted = [await envelope.summary(JAN, again.owner), await envelope.summary(FEB, again.owner)];

    assert.deepEqual(deleted.map((s) => [s.readyToAssignCents, balances(s).Food]), merged.map((s) => [s.readyToAssignCents, balances(s).Food]));
});

test('transactions move to the replacement', async () => {
    const { owner, groceries, food } = await seed();

    await remove(owner, groceries._id, { reassignTo: String(food._id) });

    assert.equal(await Transaction.countDocuments({ owner, category: food._id }), 3);
    assert.equal(await Transaction.countDocuments({ owner, category: groceries._id }), 0);
});

test('deleting with no replacement still drops the assigned history and uncategorizes the spending', async () => {
    const { owner, groceries } = await seed();

    const res = await remove(owner, groceries._id, { reassignTo: null });

    assert.equal(res.statusCode, 204);
    assert.equal(await CategoryBudget.countDocuments({ owner, category: groceries._id }), 0);
    assert.equal(await Transaction.countDocuments({ owner, category: null }), 2);
    assert.equal(await Category.countDocuments({ _id: groceries._id }), 0);
});

test('a category that does not exist is a 404 and a replacement that does not exist is refused', async () => {
    const { owner, groceries, food } = await seed();
    const missing = '000000000000000000000001';

    assert.equal((await remove(owner, groceries._id, { reassignTo: missing })).statusCode, 400);
    assert.equal((await remove(owner, missing, { reassignTo: String(food._id) })).statusCode, 404);
    assert.equal(await Category.countDocuments({ _id: groceries._id }), 1, 'nothing deleted');
});
