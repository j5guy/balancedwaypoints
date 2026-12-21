// Closing an account stops the schedules that move money through it.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

process.env.sessionSecret = process.env.sessionSecret || 'test-session-secret';

const Account = require('../models/account');
const Schedule = require('../models/schedule');
const Transaction = require('../models/transaction');
const { runDueSchedules } = require('../services/schedules/scheduler');
const accountsController = require('../controllers/accountsController');
const schedulesController = require('../controllers/schedulesController');
const { fakeRes } = require('./helpers');
const db = require('./dbHelpers');

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(db.reset);

const monthly = { kind: 'interval', unit: 'months', interval: 1 };
const daysAgo = (n) => new Date(Date.now() - n * 24 * 60 * 60 * 1000);

async function world() {
    const owner = String(db.newOwner());
    const [checking, savings] = await Account.create([{ owner, name: 'Checking' }, { owner, name: 'Old savings' }]);
    const schedule = await Schedule.create({
        owner, name: 'Save', account: checking._id, transferAccount: savings._id, amountCents: -5000,
        frequency: monthly, nextDate: daysAgo(3), autoEnter: true
    });
    const call = async (fn, id, body) => {
        const res = fakeRes();
        await fn({ params: { id: String(id) }, body, query: {}, session: { userId: owner } }, res);
        assert.equal(res.statusCode, 200);
        return res.body;
    };
    return { owner, savings, schedule, call };
}

test('closing the target of a transfer schedule pauses it, and nothing is posted', async () => {
    const { owner, savings, schedule, call } = await world();

    assert.equal((await call(accountsController.update, savings._id, { closed: true })).pausedSchedules, 1);
    await runDueSchedules();

    assert.equal(await Transaction.countDocuments({ owner }), 0);
    const paused = await Schedule.findById(schedule._id);
    assert.deepEqual([paused.active, paused.autoEnter, paused.pausedByClose], [false, false, true]);
    assert.equal(String(paused.transferAccount), String(savings._id));
});

test('the scheduler pauses schedules on an account that was already closed', async () => {
    const { owner, savings, schedule } = await world();
    await Account.updateOne({ _id: savings._id }, { closed: true });

    await runDueSchedules();

    assert.equal(await Transaction.countDocuments({ owner }), 0);
    assert.equal((await Schedule.findById(schedule._id)).pausedByClose, true);
});

test('saving a paused schedule resumes it only once the account is open again', async () => {
    const { savings, schedule, call } = await world();
    await call(accountsController.update, savings._id, { closed: true });

    await call(schedulesController.update, schedule._id, { name: 'Save more' });
    assert.equal((await Schedule.findById(schedule._id)).active, false);

    await call(accountsController.update, savings._id, { closed: false });
    await call(schedulesController.update, schedule._id, { name: 'Save more' });
    const resumed = await Schedule.findById(schedule._id);
    assert.deepEqual([resumed.active, resumed.pausedByClose, resumed.autoEnter], [true, false, false]);
});
