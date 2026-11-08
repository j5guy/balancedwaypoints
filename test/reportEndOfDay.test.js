const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

process.env.sessionSecret = process.env.sessionSecret || 'test-session-secret';

const Account = require('../models/account');
const Category = require('../models/category');
const CategoryGroup = require('../models/categoryGroup');
const Transaction = require('../models/transaction');
const spendingByCategory = require('../services/reports/spendingByCategory');
const incomeVsExpense = require('../services/reports/incomeVsExpense');
const summary = require('../services/reports/summary');
const transactionsDb = require('../services/database/transactions');
const { endOfDay } = require('../utils/dateRange');
const { parseRows } = require('../services/import/simplefinImport');
const db = require('./dbHelpers');

// The Reports page sends `to` as a bare YYYY-MM-DD. new Date('2026-10-31') is midnight, so a row stamped later that
// day (a bank-synced one made before 1.9.4) used to fall off the last day of the range and the month's numbers
// stopped matching the register.

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(db.reset);

async function seed() {
    const owner = db.newOwner();
    const account = await Account.create({ owner, name: 'Checking' });
    const group = await CategoryGroup.create({ owner, name: 'Living' });
    const food = await Category.create({ owner, name: 'Food', group: group._id });
    const row = (date, amountCents, extra = {}) => Transaction.create({ owner, account: account._id, date: new Date(date), amountCents, cleared: 'cleared', ...extra });
    // Midnight on the first, a mid-afternoon bank row on the last day of the range, and one the day after.
    await row('2026-10-01T00:00:00.000Z', -1000, { category: food._id });
    await row('2026-10-31T15:00:00.000Z', -2500, { category: food._id });
    await row('2026-10-31T00:00:00.000Z', 4000);
    await row('2026-11-01T00:00:00.000Z', -9999, { category: food._id });
    return { owner, account };
}

test('endOfDay turns a bare date into the end of that day and leaves anything else alone', () => {
    assert.equal(endOfDay('2026-10-31'), '2026-10-31T23:59:59.999Z');
    assert.equal(endOfDay('2026-10-31T12:00:00.000Z'), '2026-10-31T12:00:00.000Z');
    assert.equal(endOfDay(undefined), undefined);
    const date = new Date('2026-10-31T12:00:00.000Z');
    assert.equal(endOfDay(date), date);
});

test('Spending by Category counts a row from the afternoon of the last day', async () => {
    const { owner } = await seed();

    const rows = await spendingByCategory({ from: '2026-10-01', to: '2026-10-31', ownerId: String(owner) });

    assert.equal(rows.length, 1);
    assert.equal(rows[0].totalCents, -3500, 'the first of the month and the afternoon row of the last day');
});

test('Income vs Expense counts a row from the afternoon of the last day', async () => {
    const { owner } = await seed();

    const rows = await incomeVsExpense({ from: '2026-10-01', to: '2026-10-31', ownerId: String(owner) });

    assert.equal(rows.length, 1);
    assert.equal(rows[0].month, '2026-10');
    assert.equal(rows[0].incomeCents, 4000);
    assert.equal(rows[0].expenseCents, -3500);
});

test('the dashboard summary counts a row from the afternoon of the last day', async () => {
    const { owner } = await seed();

    const result = await summary({ from: '2026-10-01', to: '2026-10-31', ownerId: String(owner) });

    assert.equal(result.totalIncomeCents, 4000);
    assert.equal(result.totalExpenseCents, -3500);
});

test('the transaction list takes a bare end date the same way', async () => {
    const { owner } = await seed();

    const rows = await transactionsDb.list(owner, { from: '2026-10-01', to: '2026-10-31' });

    assert.equal(rows.length, 3);
});

// Bank timestamps are real instants; the app stores calendar days.
const bankAccount = (postedIso) => ({ transactions: [{ id: 't1', posted: Date.parse(postedIso) / 1000, amount: '-5.00', payee: 'Late dinner' }] });

test('a 9 pm purchase in New York on Oct 31 is dated Oct 31, not Nov 1', () => {
    const { rows } = parseRows(bankAccount('2026-11-01T01:00:00.000Z'), 'acct', 'America/New_York');

    assert.equal(rows[0].date, '2026-10-31T00:00:00.000Z');
});

test('the day follows the time zone it is given', () => {
    const instant = '2026-10-31T18:42:00.000Z';

    assert.equal(parseRows(bankAccount(instant), 'a', 'America/New_York').rows[0].date, '2026-10-31T00:00:00.000Z');
    assert.equal(parseRows(bankAccount(instant), 'a', 'Australia/Sydney').rows[0].date, '2026-11-01T00:00:00.000Z');
});

test('without a time zone the bank\'s timestamp is kept as it was', () => {
    const { rows } = parseRows(bankAccount('2026-10-31T18:42:00.000Z'), 'acct');

    assert.equal(rows[0].date, '2026-10-31T18:42:00.000Z');
});
