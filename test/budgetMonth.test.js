const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const Category = require('../models/category');
const CategoryGroup = require('../models/categoryGroup');
const CategoryBudget = require('../models/categoryBudget');
const budgets = require('../controllers/budgetsController');
const reports = require('../controllers/reportsController');
const categoryBudgetsDb = require('../services/database/categoryBudgets');
const { isMonth, checkMonth } = require('../utils/month');
const { fakeRes } = require('./helpers');
const db = require('./dbHelpers');

// A budget month must be a real month. 2026-13 or 2026-00 used to be accepted, which stored a row no month page can
// show (but that still counts as assigned money in every later month) or made the month page fail.

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(db.reset);

const BAD = ['2026-13', '2026-00', '9999-99', '1999-12', '2101-01', '2026-1', '26-01', 'abcd-ef', '2026-13-01', '2026-01 ', ' 2026-01', '2026/01', ''];

async function setup() {
    const owner = db.newOwner();
    const group = await CategoryGroup.create({ owner, name: 'Bills' });
    const category = await Category.create({ owner, name: 'Rent', group: group._id });
    return { owner, categoryId: String(category._id) };
}

const call = async (fn, owner, { params = {}, body = {}, query = {} } = {}) => {
    const res = fakeRes();
    await fn({ params, body, query, session: { userId: String(owner) }, authUserId: String(owner) }, res);
    return res;
};

test('only real months from 2000-01 to 2100-12 pass', () => {
    for (const ok of ['2000-01', '2026-01', '2026-09', '2026-10', '2026-12', '2100-12']) assert.equal(isMonth(ok), true, ok);
    for (const bad of BAD) assert.equal(isMonth(bad), false, JSON.stringify(bad));
    for (const bad of [null, undefined, 202601, {}, ['2026-01']]) assert.equal(isMonth(bad), false);
    assert.equal(checkMonth('month', undefined, { required: false }), null);
    assert.match(checkMonth('month', '2026-13'), /month must be a real month/);
});

test('getMonth refuses an impossible month with a 400', async () => {
    const { owner } = await setup();
    for (const month of BAD.filter(Boolean)) {
        const res = await call(budgets.getMonth, owner, { params: { month } });
        assert.equal(res.statusCode, 400, JSON.stringify(month));
        assert.match(res.body.error, /month/);
    }
    assert.equal((await call(budgets.getMonth, owner, { params: { month: '2026-12' } })).statusCode, 200);
});

test('assign refuses an impossible month and writes nothing', async () => {
    const { owner, categoryId } = await setup();
    for (const month of ['2026-13', '2026-00', '9999-99']) {
        const res = await call(budgets.assign, owner, { params: { month, categoryId }, body: { assignedCents: 5000 } });
        assert.equal(res.statusCode, 400, month);
    }
    assert.equal(await CategoryBudget.collection.countDocuments({}), 0);

    const ok = await call(budgets.assign, owner, { params: { month: '2026-12', categoryId }, body: { assignedCents: 5000 } });
    assert.equal(ok.statusCode, 200);
    assert.equal(await CategoryBudget.collection.countDocuments({ month: '2026-12', assignedCents: 5000 }), 1);
});

test('copyFrom refuses an impossible month on either side and writes nothing', async () => {
    const { owner, categoryId } = await setup();
    await call(budgets.assign, owner, { params: { month: '2026-11', categoryId }, body: { assignedCents: 7000 } });

    for (const [month, fromMonth] of [['2026-13', '2026-11'], ['2026-12', '2026-00'], ['2026-12', '9999-99'], ['2026-12', undefined]]) {
        const res = await call(budgets.copyFrom, owner, { params: { month }, body: { fromMonth } });
        assert.equal(res.statusCode, 400, `${month} from ${fromMonth}`);
    }
    assert.equal(await CategoryBudget.collection.countDocuments({}), 1);

    const ok = await call(budgets.copyFrom, owner, { params: { month: '2026-12' }, body: { fromMonth: '2026-11' } });
    assert.equal(ok.statusCode, 200);
    assert.equal(await CategoryBudget.collection.countDocuments({ month: '2026-12', assignedCents: 7000 }), 1);
});

test('the database layer refuses an impossible month too', async () => {
    const { owner, categoryId } = await setup();
    await assert.rejects(() => categoryBudgetsDb.assign(categoryId, '2026-13', 100, owner), /month/);
    await assert.rejects(() => categoryBudgetsDb.copyMonth('2026-11', '2026-00', owner), /month/);
    await assert.rejects(() => categoryBudgetsDb.copyMonth('2026-13', '2026-12', owner), /month/);
    assert.equal(await CategoryBudget.collection.countDocuments({}), 0);
});

test('the schema refuses an impossible month and a bad amount', async () => {
    const owner = db.newOwner();
    const category = new mongoose.Types.ObjectId();
    const row = (extra) => new CategoryBudget({ owner, category, month: '2026-12', assignedCents: 100, ...extra });
    await row({}).validate();
    await assert.rejects(() => row({ month: '2026-13' }).validate(), /real month/);
    await assert.rejects(() => row({ month: '2026-00' }).validate(), /real month/);
    await assert.rejects(() => row({ assignedCents: 1.5 }).validate(), /whole number/);
    await assert.rejects(() => row({ assignedCents: 1e13 }).validate(), /too large/);
});

test('the spending report refuses an impossible month', async () => {
    const { owner } = await setup();
    for (const month of ['2026-13', '2026-00']) {
        const res = await call(reports.spending, owner, { query: { month } });
        assert.equal(res.statusCode, 400, month);
    }
    assert.equal((await call(reports.spending, owner, { query: { month: '2026-12' } })).statusCode, 200);
    assert.equal((await call(reports.spending, owner, { query: {} })).statusCode, 200);
});
