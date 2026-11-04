// Envelope-budgeting math (YNAB/Actual-style "Ready to Assign" + rolling
// per-category balances). Nothing here is stored — it's all derived on read
// from Account.startingBalanceCents, CategoryBudget rows, and Transaction
// amounts, so there's never a stored balance to get out of sync.
//
// Simplification made for v1: every figure is computed "as of the end of the
// viewed month" (assigned/activity up to and including that month, ignoring
// anything dated after it). That keeps the core invariant exactly true for
// whatever month you're looking at:
//
//   sum(on-budget account balances through that month)
//     = readyToAssignCents + sum(category balances through that month)
//
// Only on-budget accounts take part in either side of that equation. A
// category on a transaction in an off-budget account is ignored here (it is
// kept on the transaction, just not budgeted), so it can't change Ready to
// Assign or an envelope. A transfer from an on-budget account to an off-budget
// one has no category, so it lowers the on-budget total, and Ready to Assign
// with it, with no envelope to take it from.
//
// One consequence: assigning money to a future month before it arrives isn't
// supported (Ready to Assign only reflects the viewed month and earlier).
const mongoose = require('mongoose');
const Account = require('../../models/account');
const Transaction = require('../../models/transaction');
const categoriesDb = require('../database/categories');
const categoryBudgetsDb = require('../database/categoryBudgets');
const { onBudgetAccountIds } = require('./onBudgetAccounts');

function monthEndExclusive(month) {
    const [year, monthNum] = month.split('-').map(Number);
    return new Date(Date.UTC(year, monthNum, 1)); // first instant of the following month
}

async function onBudgetAccountBalanceThroughMonth(month, ownerId) {
    const end = monthEndExclusive(month);
    const accounts = await Account.find({ owner: ownerId, onBudget: true }).exec();
    if (accounts.length === 0) return 0;
    const ids = accounts.map(a => a._id);
    const startingTotal = accounts.reduce((sum, a) => sum + a.startingBalanceCents, 0);
    // .aggregate() bypasses Mongoose's usual query-side ObjectId casting —
    // req.session.userId round-trips through the session store's JSON
    // serialization as a plain string, so owner needs an explicit cast here
    // the same way category/account ids already get below.
    const [agg] = await Transaction.aggregate([
        { $match: { owner: new mongoose.Types.ObjectId(ownerId), account: { $in: ids }, date: { $lt: end } } },
        { $group: { _id: null, total: { $sum: '$amountCents' } } }
    ]);
    return startingTotal + (agg ? agg.total : 0);
}

// Activity for every category in one pass: { through } is everything dated before the end of `month`, { exact } is
// just that month. A transaction counts toward its own category, and each split line toward its line's category
// (a split transaction has no category of its own). One aggregation with two branches replaces the two-per-
// category round trips this used to make, which scanned the owner's whole history each time. Returns
// Map(categoryId string -> { through, exact }).
async function activityByCategory(month, ownerId) {
    const end = monthEndExclusive(month);
    const monthStart = new Date(`${month}-01T00:00:00.000Z`);
    const inMonth = (amount) => ({ $sum: { $cond: [{ $gte: ['$date', monthStart] }, amount, 0] } });
    // Only on-budget accounts: a category on a transaction in an off-budget account never came out of the money
    // Ready to Assign is measured against, so counting it would conjure (or swallow) money to assign.
    const accountIds = await onBudgetAccountIds(ownerId);
    const [facets] = await Transaction.aggregate([
        { $match: { owner: new mongoose.Types.ObjectId(ownerId), account: { $in: accountIds }, date: { $lt: end } } },
        { $facet: {
            direct: [
                { $match: { category: { $ne: null } } },
                { $group: { _id: '$category', through: { $sum: '$amountCents' }, exact: inMonth('$amountCents') } }
            ],
            splits: [
                { $unwind: '$splits' },
                { $group: { _id: '$splits.category', through: { $sum: '$splits.amountCents' }, exact: inMonth('$splits.amountCents') } }
            ]
        } }
    ]);
    const byCategory = new Map();
    for (const row of [...facets.direct, ...facets.splits]) {
        const key = String(row._id);
        const entry = byCategory.get(key) || { through: 0, exact: 0 };
        entry.through += row.through;
        entry.exact += row.exact;
        byCategory.set(key, entry);
    }
    return byCategory;
}

// Full summary for the budget page: per-category assigned/activity for the
// viewed month plus its rolling balance, and the top-line Ready to Assign.
async function summary(month, ownerId) {
    const categories = await categoriesDb.list(ownerId);
    const budgetable = categories.filter(c => !c.group.isIncome);
    // Income categories have no envelope (no assigned/balance — the whole
    // point of "Ready to Assign" is that income isn't pre-allocated), so
    // they're kept out of `budgetable`/categoryResults entirely. They still
    // get their own activity-only figure here so the budget page can show a
    // total per income group (see budgetsController.js's serializeSummary).
    const incomeCategoriesList = categories.filter(c => c.group.isIncome);
    const budgetRows = await categoryBudgetsDb.upToMonth(month, ownerId);

    const assignedThroughMonthByCategory = new Map();
    const assignedThisMonthByCategory = new Map();
    budgetRows.forEach(row => {
        const key = String(row.category);
        assignedThroughMonthByCategory.set(key, (assignedThroughMonthByCategory.get(key) || 0) + row.assignedCents);
        if (row.month === month) assignedThisMonthByCategory.set(key, row.assignedCents);
    });

    const activity = await activityByCategory(month, ownerId);
    const activityOf = (category) => activity.get(String(category._id)) || { through: 0, exact: 0 };

    const categoryResults = budgetable.map((category) => {
        const key = String(category._id);
        return {
            category,
            assignedCents: assignedThisMonthByCategory.get(key) || 0,
            activityCents: activityOf(category).exact,
            balanceCents: (assignedThroughMonthByCategory.get(key) || 0) + activityOf(category).through
        };
    });

    const incomeCategoryResults = incomeCategoriesList.map((category) => ({
        category,
        activityCents: activityOf(category).exact
    }));

    const totalCategoryBalance = categoryResults.reduce((sum, c) => sum + c.balanceCents, 0);
    const onBudgetBalance = await onBudgetAccountBalanceThroughMonth(month, ownerId);
    const readyToAssignCents = onBudgetBalance - totalCategoryBalance;

    return {
        month,
        readyToAssignCents,
        onBudgetBalanceCents: onBudgetBalance,
        categories: categoryResults,
        incomeCategories: incomeCategoryResults
    };
}

module.exports = { summary, monthEndExclusive, onBudgetAccountBalanceThroughMonth, activityByCategory };
