const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Account = require('../models/account');
const Category = require('../models/category');
const CategoryGroup = require('../models/categoryGroup');
const CategoryBudget = require('../models/categoryBudget');
const Transaction = require('../models/transaction');
const envelope = require('../services/budget/envelope');
const db = require('./dbHelpers');

// Envelope math against a real database: Ready to Assign and category balances across months, with income,
// a split, transfers (on-budget and to an off-budget account) and a month boundary at UTC midnight.
//
// The invariant under test (see services/budget/envelope.js):
//   sum(on-budget account balances) = readyToAssign + sum(category balances)

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(db.reset);

const at = (iso) => new Date(iso);
const sum = (rows, pick) => rows.reduce((total, row) => total + pick(row), 0);

async function seed() {
    const owner = db.newOwner();
    const [bills, fun, incomeGroup] = await CategoryGroup.create([
        { owner, name: 'Bills' }, { owner, name: 'Fun' }, { owner, name: 'Income', isIncome: true }
    ]);
    const [rent, groceries, play, salary] = await Category.create([
        { owner, name: 'Rent', group: bills._id },
        { owner, name: 'Groceries', group: bills._id },
        { owner, name: 'Play', group: fun._id },
        { owner, name: 'Salary', group: incomeGroup._id }
    ]);
    const [checking, savings, brokerage] = await Account.create([
        { owner, name: 'Checking', startingBalanceCents: 100000 },
        { owner, name: 'Savings', startingBalanceCents: 50000 },
        { owner, name: 'Brokerage', startingBalanceCents: 999999, onBudget: false }
    ]);

    const tx = (account, date, amountCents, extra = {}) => ({ owner, account: account._id, date: at(date), amountCents, cleared: 'cleared', ...extra });
    const toSavings = new mongoose.Types.ObjectId();
    const toBrokerage = new mongoose.Types.ObjectId();
    await Transaction.create([
        tx(checking, '2026-01-02T00:00:00.000Z', 300000, { category: salary._id }),
        tx(checking, '2026-01-05T00:00:00.000Z', -120000, { category: rent._id }),
        tx(checking, '2026-01-10T00:00:00.000Z', -9000, { splits: [{ category: groceries._id, amountCents: -6000 }, { category: play._id, amountCents: -3000 }] }),
        // Checking -> Savings: both on budget, so no net effect on the on-budget total.
        tx(checking, '2026-01-15T00:00:00.000Z', -20000, { transferId: toSavings, transferAccount: savings._id }),
        tx(savings, '2026-01-15T00:00:00.000Z', 20000, { transferId: toSavings, transferAccount: checking._id }),
        // Checking -> Brokerage (off budget): the on-budget total drops.
        tx(checking, '2026-01-20T00:00:00.000Z', -10000, { transferId: toBrokerage, transferAccount: brokerage._id }),
        tx(brokerage, '2026-01-20T00:00:00.000Z', 10000, { transferId: toBrokerage, transferAccount: checking._id }),
        // Last instant of January still counts as January...
        tx(checking, '2026-01-31T23:30:00.000Z', -2500, { category: groceries._id }),
        // ...and the first instant of February does not.
        tx(checking, '2026-02-01T00:00:00.000Z', -4000, { category: groceries._id }),
        tx(checking, '2026-02-03T00:00:00.000Z', -120000, { category: rent._id }),
        tx(checking, '2026-03-01T00:00:00.000Z', 300000, { category: salary._id })
    ]);
    await CategoryBudget.create([
        { owner, category: rent._id, month: '2026-01', assignedCents: 120000 },
        { owner, category: rent._id, month: '2026-02', assignedCents: 120000 },
        { owner, category: groceries._id, month: '2026-01', assignedCents: 20000 },
        { owner, category: play._id, month: '2026-01', assignedCents: 5000 }
    ]);
    return { owner };
}

const byName = (summary) => Object.fromEntries(summary.categories.map((c) => [c.category.name, c]));

test('Ready to Assign and category balances are right for January', async () => {
    const { owner } = await seed();
    const jan = await envelope.summary('2026-01', owner);
    const cats = byName(jan);

    assert.equal(jan.onBudgetBalanceCents, 308500);
    assert.equal(cats.Rent.balanceCents, 0);
    assert.equal(cats.Groceries.balanceCents, 11500);   // 20000 assigned - 6000 (split) - 2500
    assert.equal(cats.Play.balanceCents, 2000);          // 5000 assigned - 3000 (split)
    assert.equal(jan.readyToAssignCents, 295000);
    assert.equal(cats.Groceries.activityCents, -8500);
    assert.equal(jan.incomeCategories[0].activityCents, 300000);
});

test('February picks up from January: the month boundary is UTC midnight and balances roll forward', async () => {
    const { owner } = await seed();
    const feb = await envelope.summary('2026-02', owner);
    const cats = byName(feb);

    assert.equal(feb.onBudgetBalanceCents, 184500);
    assert.equal(cats.Rent.balanceCents, 0);
    assert.equal(cats.Groceries.balanceCents, 7500);
    assert.equal(cats.Groceries.activityCents, -4000);   // only the Feb 1 00:00 row, not the Jan 31 23:30 one
    assert.equal(feb.readyToAssignCents, 175000);
});

test('March adds the new income to Ready to Assign', async () => {
    const { owner } = await seed();
    const mar = await envelope.summary('2026-03', owner);
    assert.equal(mar.readyToAssignCents, 475000);
});

test('the invariant holds in every month, checked against raw transaction totals', async () => {
    const { owner } = await seed();
    for (const month of ['2025-12', '2026-01', '2026-02', '2026-03', '2026-04']) {
        const summary = await envelope.summary(month, owner);
        const end = envelope.monthEndExclusive(month);

        // On-budget balance computed independently of the service's own helper.
        const accounts = await Account.find({ owner, onBudget: true });
        const rows = await Transaction.find({ owner, account: { $in: accounts.map((a) => a._id) }, date: { $lt: end } });
        const expectedOnBudget = sum(accounts, (a) => a.startingBalanceCents) + sum(rows, (r) => r.amountCents);

        assert.equal(summary.onBudgetBalanceCents, expectedOnBudget, `${month}: on-budget total`);
        assert.equal(
            summary.onBudgetBalanceCents,
            summary.readyToAssignCents + sum(summary.categories, (c) => c.balanceCents),
            `${month}: on-budget = Ready to Assign + category balances`
        );
    }
});

test("another owner's data never leaks into the figures", async () => {
    const { owner } = await seed();
    const other = db.newOwner();
    const [group] = await CategoryGroup.create([{ owner: other, name: 'Bills' }]);
    const [category] = await Category.create([{ owner: other, name: 'Rent', group: group._id }]);
    const [account] = await Account.create([{ owner: other, name: 'Checking', startingBalanceCents: 777 }]);
    await Transaction.create([{ owner: other, account: account._id, date: at('2026-01-05T00:00:00.000Z'), amountCents: -500, category: category._id }]);

    const jan = await envelope.summary('2026-01', owner);
    assert.equal(jan.onBudgetBalanceCents, 308500);
    assert.equal(jan.readyToAssignCents, 295000);
});

test('copying a month creates the target rows, overwrites existing ones and leaves other months alone', async () => {
    const { owner } = await seed();
    const categoryBudgetsDb = require('../services/database/categoryBudgets');
    const groceries = await Category.findOne({ owner, name: 'Groceries' });
    await CategoryBudget.create({ owner, category: groceries._id, month: '2026-03', assignedCents: 1 });   // gets overwritten

    const copied = await categoryBudgetsDb.copyMonth('2026-01', '2026-03', owner);

    assert.equal(copied, 3);
    const march = await CategoryBudget.find({ owner, month: '2026-03' });
    assert.equal(march.length, 3);
    assert.equal(march.find((r) => String(r.category) === String(groceries._id)).assignedCents, 20000);
    assert.equal(await CategoryBudget.countDocuments({ owner, month: '2026-01' }), 3);
    assert.equal(await CategoryBudget.countDocuments({ owner, month: '2026-02' }), 1);
});

// Category activity in an account that isn't on the budget never came out of the money Ready to Assign is measured
// against, so it must not move Ready to Assign or any envelope.
async function addOffBudgetActivity(owner) {
    const rent = await Category.findOne({ owner, name: 'Rent' });
    const groceries = await Category.findOne({ owner, name: 'Groceries' });
    const play = await Category.findOne({ owner, name: 'Play' });
    const salary = await Category.findOne({ owner, name: 'Salary' });
    const [loan] = await Account.create([{ owner, name: 'Mortgage', startingBalanceCents: -20000000, onBudget: false }]);
    const tx = (date, amountCents, extra = {}) => ({ owner, account: loan._id, date: at(date), amountCents, cleared: 'cleared', ...extra });
    await Transaction.create([
        tx('2026-01-08T00:00:00.000Z', -50000, { category: rent._id }),                 // "Mortgage interest"
        tx('2026-01-09T00:00:00.000Z', -9000, { splits: [{ category: groceries._id, amountCents: -6000 }, { category: play._id, amountCents: -3000 }] }),
        tx('2026-02-02T00:00:00.000Z', 700, { category: salary._id }),
        tx('2026-03-02T00:00:00.000Z', -1200, { category: groceries._id })
    ]);
    return loan;
}

const figures = (summary) => ({
    onBudget: summary.onBudgetBalanceCents,
    readyToAssign: summary.readyToAssignCents,
    categories: summary.categories.map((c) => [c.category.name, c.assignedCents, c.activityCents, c.balanceCents]).sort(),
    income: summary.incomeCategories.map((c) => [c.category.name, c.activityCents]).sort()
});

test('categorized transactions in an off-budget account change nothing in the budget', async () => {
    const { owner } = await seed();
    const months = ['2026-01', '2026-02', '2026-03', '2026-04'];
    const before = {};
    for (const month of months) before[month] = figures(await envelope.summary(month, owner));

    await addOffBudgetActivity(owner);

    for (const month of months) {
        const after = figures(await envelope.summary(month, owner));
        assert.deepEqual(after, before[month], month);
        assert.equal(after.onBudget, after.readyToAssign + sum(after.categories, (c) => c[3]), `${month}: invariant`);
    }
});

test('turning an account off-budget gives the same figures as if it had never been on the budget', async () => {
    const { owner } = await seed();
    const baseline = {};
    for (const month of ['2026-01', '2026-02', '2026-03']) baseline[month] = figures(await envelope.summary(month, owner));

    const loan = await addOffBudgetActivity(owner);
    await Account.updateOne({ _id: loan._id }, { onBudget: true });
    const asOnBudget = figures(await envelope.summary('2026-01', owner));
    assert.notDeepEqual(asOnBudget, baseline['2026-01'], 'on the budget it counts');

    await Account.updateOne({ _id: loan._id }, { onBudget: false });
    for (const month of Object.keys(baseline)) {
        assert.deepEqual(figures(await envelope.summary(month, owner)), baseline[month], month);
    }
});

test('the spending report counts only on-budget accounts and agrees with the budget page', async () => {
    const spendingByCategory = require('../services/reports/spendingByCategory');
    const { owner } = await seed();
    const range = { from: '2026-01-01T00:00:00.000Z', to: '2026-01-31T23:59:59.999Z', ownerId: String(owner) };
    const before = await spendingByCategory(range);

    await addOffBudgetActivity(owner);
    const after = await spendingByCategory(range);
    assert.deepEqual(after.map((r) => [r.category.name, r.totalCents]), before.map((r) => [r.category.name, r.totalCents]));

    const jan = await envelope.summary('2026-01', owner);
    const activity = Object.fromEntries(jan.categories.map((c) => [c.category.name, c.activityCents]));
    for (const row of after) assert.equal(row.totalCents, activity[row.category.name], row.category.name);
});

test('with no on-budget account there is no budget activity and no spending', async () => {
    const spendingByCategory = require('../services/reports/spendingByCategory');
    const owner = db.newOwner();
    const [group] = await CategoryGroup.create([{ owner, name: 'Bills' }]);
    const [rent] = await Category.create([{ owner, name: 'Rent', group: group._id }]);
    const [account] = await Account.create([{ owner, name: 'House', startingBalanceCents: 100, onBudget: false }]);
    await Transaction.create([{ owner, account: account._id, date: at('2026-01-05T00:00:00.000Z'), amountCents: -500, category: rent._id }]);

    const jan = await envelope.summary('2026-01', owner);
    assert.equal(jan.readyToAssignCents, 0);
    assert.equal(jan.categories[0].balanceCents, 0);
    assert.deepEqual(await spendingByCategory({ ownerId: String(owner) }), []);
});
