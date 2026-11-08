const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

process.env.sessionSecret = process.env.sessionSecret || 'test-session-secret';

const Account = require('../models/account');
const Schedule = require('../models/schedule');
const controller = require('../controllers/schedulesController');
const schedulesDb = require('../services/database/schedules');
const scheduleReminderEmail = require('../services/mail/scheduleReminderEmail');
const { fakeRes } = require('./helpers');
const db = require('./dbHelpers');

// "Apply to this and every occurrence after" in the register stores an override and leaves the schedule's own fields
// alone. The reminder email and the Schedules table used to read the schedule's own amount, so they kept showing the old one.

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(db.reset);

const monthly = { kind: 'interval', unit: 'months', interval: 1 };
const FIRST = new Date('2030-03-01T00:00:00.000Z');

async function world() {
    const owner = db.newOwner();
    const account = await Account.create({ owner, name: 'Checking' });
    const schedule = await Schedule.create({
        owner, name: 'Rent', account: account._id, amountCents: -100000, frequency: monthly, nextDate: FIRST, notifyByEmail: true, reminderDaysBefore: 3650
    });
    return { owner, account, schedule };
}

const edit = async (owner, schedule, body) => {
    const res = fakeRes();
    await controller.setOccurrenceOverride({
        params: { id: String(schedule._id) },
        body: { occurrenceDate: FIRST.toISOString(), scope: 'forever', amountCents: -150000, ...body },
        session: { userId: owner }
    }, res);
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
};

const listed = async (owner) => {
    const res = fakeRes();
    await controller.list({ query: {}, session: { userId: owner } }, res);
    return res.body.schedules[0];
};

test('the reminder email shows the amount from "this and every occurrence after"', async () => {
    const { owner, schedule } = await world();
    await edit(owner, schedule, {});

    const [notifiable] = await schedulesDb.findNotifiable(new Date('2030-02-27T00:00:00.000Z'));
    const { html } = scheduleReminderEmail(notifiable, 'http://x.test');

    assert.match(html, /1500.00/);
    assert.doesNotMatch(html, /1000.00/);
});

test('the email uses the changed payee and notes too', async () => {
    const { owner, schedule } = await world();
    await edit(owner, schedule, { notes: 'New landlord' });

    const [notifiable] = await schedulesDb.findNotifiable(new Date('2030-02-27T00:00:00.000Z'));
    assert.match(scheduleReminderEmail(notifiable, 'http://x.test').html, /New landlord/);
});

test('an edit that starts at a later occurrence leaves this month\'s reminder alone', async () => {
    const { owner, schedule } = await world();
    await edit(owner, schedule, { occurrenceDate: '2030-05-01T00:00:00.000Z' });

    const [notifiable] = await schedulesDb.findNotifiable(new Date('2030-02-27T00:00:00.000Z'));
    assert.match(scheduleReminderEmail(notifiable, 'http://x.test').html, /1000.00/);
});

test('the Schedules list shows the next occurrence\'s amount and still reports the schedule\'s own', async () => {
    const { owner, schedule } = await world();
    assert.equal((await listed(owner)).nextAmountCents, -100000);

    await edit(owner, schedule, {});

    const row = await listed(owner);
    assert.equal(row.nextAmountCents, -150000);
    assert.equal(row.amountCents, -100000, 'the edit form keeps editing the schedule\'s own amount');
});

test('a change that starts at a later occurrence does not change the next one', async () => {
    const { owner, schedule } = await world();
    await edit(owner, schedule, { occurrenceDate: '2030-05-01T00:00:00.000Z' });

    assert.equal((await listed(owner)).nextAmountCents, -100000);
});

test('a transfer schedule keeps its sign when the next occurrence was changed', async () => {
    const { owner, account, schedule } = await world();
    const savings = await Account.create({ owner, name: 'Savings' });
    await Schedule.updateOne({ _id: schedule._id }, { transferAccount: savings._id });
    // Edited from the receiving account's register, so the client sends the positive side.
    await edit(owner, schedule, { amountCents: 150000 });

    assert.ok(account);
    assert.equal((await listed(owner)).nextAmountCents, -150000);
});

test('a deleted next occurrence sends no reminder', async () => {
    const { owner, schedule } = await world();
    const res = fakeRes();
    await controller.setOccurrenceOverride({
        params: { id: String(schedule._id) },
        body: { occurrenceDate: FIRST.toISOString(), scope: 'single', skip: true },
        session: { userId: owner }
    }, res);
    assert.equal(res.statusCode, 200);

    const { effectiveOccurrence } = require('../services/schedules/occurrenceOverrides');
    const [notifiable] = await schedulesDb.findNotifiable(new Date('2030-02-27T00:00:00.000Z'));
    assert.equal(effectiveOccurrence(notifiable, notifiable.nextDate).skip, true);
});
