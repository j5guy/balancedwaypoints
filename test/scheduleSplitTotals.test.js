const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

process.env.sessionSecret = process.env.sessionSecret || 'test-session-secret';

const Account = require('../models/account');
const Category = require('../models/category');
const Schedule = require('../models/schedule');
const Transaction = require('../models/transaction');
const controller = require('../controllers/schedulesController');
const { runDueSchedules } = require('../services/schedules/scheduler');
const { fakeRes } = require('./helpers');
const db = require('./dbHelpers');

// Editing a split schedule's amount without its split lines was accepted, so every posted occurrence had an amount and split
// lines that disagreed: the balance followed the amount, budget activity and reports followed the lines, and the difference
// silently fell out of category spending. Create already refused it; update, posting and auto-enter did not.

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(db.reset);

const monthly = { kind: 'interval', unit: 'months', interval: 1 };
const PAST = new Date('2020-01-01T00:00:00.000Z');

async function world() {
    const owner = db.newOwner();
    const account = await Account.create({ owner, name: 'Checking' });
    const group = new mongoose.Types.ObjectId();
    const groceries = await Category.create({ owner, name: 'Groceries', group });
    const household = await Category.create({ owner, name: 'Household', group });
    const lines = (a, b) => [{ category: String(groceries._id), amountCents: a }, { category: String(household._id), amountCents: b }];
    return { owner, account, lines };
}

const call = async (fn, owner, { params = {}, body = {} } = {}) => {
    const res = fakeRes();
    await fn({ params, body, query: {}, session: { userId: owner } }, res);
    return res;
};

async function splitSchedule(owner, account, lines, extra = {}) {
    const res = await call(controller.create, owner, {
        body: { name: 'Shop', account: String(account._id), amountCents: -10000, splits: lines(-6000, -4000), frequency: monthly, nextDate: '2030-03-01', ...extra }
    });
    assert.equal(res.statusCode, 201, JSON.stringify(res.body));
    return res.body;
}
const update = (owner, id, body) => call(controller.update, owner, { params: { id: String(id) }, body });

test('changing the amount of a split schedule while sending the old split lines is refused', async () => {
    const { owner, account, lines } = await world();
    const made = await splitSchedule(owner, account, lines);

    const res = await update(owner, made.id, { amountCents: -12000, splits: lines(-6000, -4000) });

    assert.equal(res.statusCode, 400);
    assert.match(res.body.error, /add up/);
    assert.equal((await Schedule.findById(made.id)).amountCents, -10000, 'nothing was saved');
});

test('a request that sends only the amount is refused too, since the stored lines would keep the old total', async () => {
    const { owner, account, lines } = await world();
    const made = await splitSchedule(owner, account, lines);

    const res = await update(owner, made.id, { amountCents: -12000 });

    assert.equal(res.statusCode, 400);
    assert.equal((await Schedule.findById(made.id)).amountCents, -10000);
});

test('the amount and split lines changed together, adding up, are saved', async () => {
    const { owner, account, lines } = await world();
    const made = await splitSchedule(owner, account, lines);

    const res = await update(owner, made.id, { amountCents: -12000, splits: lines(-7200, -4800) });

    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    assert.equal(res.body.amountCents, -12000);
});

test('changing only the split lines so they no longer add up is refused', async () => {
    const { owner, account, lines } = await world();
    const made = await splitSchedule(owner, account, lines);

    assert.equal((await update(owner, made.id, { splits: lines(-6000, -3000) })).statusCode, 400);
});

test('removing the split lines lets the amount change freely', async () => {
    const { owner, account, lines } = await world();
    const made = await splitSchedule(owner, account, lines);

    const res = await update(owner, made.id, { amountCents: -12000, splits: [] });

    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
});

test('an unrelated edit of a schedule saved out of step earlier is not blocked', async () => {
    const { owner, account, lines } = await world();
    const made = await splitSchedule(owner, account, lines);
    await Schedule.updateOne({ _id: made.id }, { amountCents: -12000 });   // as an older version left it

    const res = await update(owner, made.id, { autoEnter: false });

    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
});

test('a plain schedule and a transfer schedule are unaffected', async () => {
    const { owner, account } = await world();
    const savings = await Account.create({ owner, name: 'Savings' });
    const plain = await call(controller.create, owner, { body: { name: 'Rent', account: String(account._id), amountCents: -100000, frequency: monthly, nextDate: '2030-03-01' } });
    assert.equal((await update(owner, plain.body.id, { amountCents: -110000 })).statusCode, 200);

    const transfer = await call(controller.create, owner, { body: { name: 'Save', account: String(account._id), transferAccount: String(savings._id), amountCents: -5000, frequency: monthly, nextDate: '2030-03-01' } });
    assert.equal((await update(owner, transfer.body.id, { amountCents: -7000 })).statusCode, 200);
});

for (const bad of ['abc', 1.5, -1, 366, 1e9, 'Infinity']) {
    test(`a reminder of ${JSON.stringify(bad)} days is a 400 on create and update`, async () => {
        const { owner, account } = await world();
        const base = { name: 'Rent', account: String(account._id), amountCents: -100, frequency: monthly, nextDate: '2030-03-01' };
        assert.equal((await call(controller.create, owner, { body: { ...base, reminderDaysBefore: bad } })).statusCode, 400);

        const ok = await call(controller.create, owner, { body: base });
        assert.equal((await update(owner, ok.body.id, { reminderDaysBefore: bad })).statusCode, 400);
        assert.equal((await Schedule.findById(ok.body.id)).reminderDaysBefore, 3);
    });
}

test('0 and 365 days are accepted', async () => {
    const { owner, account } = await world();
    for (const days of [0, 365]) {
        const res = await call(controller.create, owner, { body: { name: 'Rent', account: String(account._id), amountCents: -100, frequency: monthly, nextDate: '2030-03-01', reminderDaysBefore: days } });
        assert.equal(res.statusCode, 201, `${days}: ${JSON.stringify(res.body)}`);
        assert.equal(res.body.reminderDaysBefore, days);
    }
});

// --- posting a schedule that is already out of step ---

async function brokenSchedule(owner, account, lines, extra = {}) {
    // Stored directly, the way an older version could have left it: a $120 amount over $100 of split lines.
    return Schedule.create({
        owner, name: 'Broken', account: account._id, amountCents: -12000, splits: lines(-6000, -4000).map((l) => ({ ...l, category: new mongoose.Types.ObjectId(l.category) })),
        frequency: monthly, nextDate: PAST, endDate: new Date('2020-01-15T00:00:00.000Z'), autoEnter: true, ...extra
    });
}

test('auto-enter does not post a schedule whose split lines do not add up, and switches it to reminder-only', async () => {
    const { owner, account, lines } = await world();
    const s = await brokenSchedule(owner, account, lines);

    await runDueSchedules();

    assert.equal(await Transaction.countDocuments({ owner }), 0);
    const after = await Schedule.findById(s._id);
    assert.equal(after.autoEnter, false);
    assert.equal(after.active, true, 'still there as a reminder');
});

test('auto-enter still posts a schedule whose lines add up', async () => {
    const { owner, account, lines } = await world();
    await brokenSchedule(owner, account, lines, { amountCents: -10000 });

    await runDueSchedules();

    const [txn] = await Transaction.find({ owner }).lean();
    assert.ok(txn);
    assert.equal(txn.amountCents, -10000);
    assert.equal(txn.splits.reduce((sum, s) => sum + s.amountCents, 0), -10000);
});

test('posting an occurrence by hand is refused while the lines do not add up', async () => {
    const { owner, account, lines } = await world();
    const s = await brokenSchedule(owner, account, lines, { autoEnter: false });

    const res = await call(controller.postOccurrence, owner, { params: { id: String(s._id) }, body: { occurrenceDate: PAST.toISOString(), postTo: 'scheduled' } });

    assert.equal(res.statusCode, 400);
    assert.match(res.body.error, /don't add up/);
    assert.equal(await Transaction.countDocuments({ owner }), 0);
});
