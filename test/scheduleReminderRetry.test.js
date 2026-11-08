const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

process.env.sessionSecret = process.env.sessionSecret || 'test-session-secret';

const Account = require('../models/account');
const Schedule = require('../models/schedule');
const User = require('../models/user');
const userMailer = require('../services/mail/userMailer');
const runScheduleReminderEmails = require('../services/jobs/scheduleReminderEmailJob');
const { stub } = require('./helpers');
const db = require('./dbHelpers');

// The reminder was recorded as sent whether or not the email went out, so one SMTP hiccup (or turning the option on
// before a mail server existed) lost that occurrence's reminder for good.

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(db.reset);

const DUE = new Date('2030-03-01T00:00:00.000Z');
const T0 = new Date('2030-02-27T00:00:00.000Z');
const HOUR = 60 * 60 * 1000;
const monthly = { kind: 'interval', unit: 'months', interval: 1 };

async function world() {
    const owner = db.newOwner();
    await User.collection.insertOne({ _id: owner, email: 'owner@example.test', displayName: 'Owner' });
    const account = await Account.create({ owner, name: 'Checking' });
    const schedule = await Schedule.create({
        owner, name: 'Rent', account: account._id, amountCents: -1000, frequency: monthly, nextDate: DUE, notifyByEmail: true, reminderDaysBefore: 3650
    });
    return { owner, schedule };
}

// Replaces the mailer with one that answers from a list, one answer per call.
function mailer(t, ...answers) {
    const calls = [];
    stub(t, userMailer, 'sendMailAsUserDetailed', async (user, message) => {
        calls.push(message);
        return answers[Math.min(calls.length, answers.length) - 1];
    });
    return calls;
}

const OK = { ok: true };
const REJECTED = { ok: false, transient: true, reason: 'Your mail server rejected the message: 421 try later' };
const NO_SERVER = { ok: false, reason: 'No mail server is available.' };
const reload = (schedule) => Schedule.findById(schedule._id);

test('a sent reminder is recorded and not sent again', async (t) => {
    const { schedule } = await world();
    const calls = mailer(t, OK);

    await runScheduleReminderEmails(T0);
    await runScheduleReminderEmails(new Date(T0.getTime() + 2 * HOUR));

    assert.equal(calls.length, 1);
    assert.equal((await reload(schedule)).lastNotifiedForDate.getTime(), DUE.getTime());
});

test('a failed send is not recorded as sent, waits an hour, then tries again', async (t) => {
    const { schedule } = await world();
    const calls = mailer(t, REJECTED, OK);

    await runScheduleReminderEmails(T0);
    let saved = await reload(schedule);
    assert.equal(saved.lastNotifiedForDate, null, 'not marked as notified');
    assert.ok(saved.lastNotifyAttemptAt);

    await runScheduleReminderEmails(new Date(T0.getTime() + 15 * 60 * 1000));
    assert.equal(calls.length, 1, 'not retried within the hour');

    await runScheduleReminderEmails(new Date(T0.getTime() + 61 * 60 * 1000));
    assert.equal(calls.length, 2, 'retried after the hour');
    saved = await reload(schedule);
    assert.equal(saved.lastNotifiedForDate.getTime(), DUE.getTime());
    assert.equal(saved.lastNotifyAttemptAt, null);

    await runScheduleReminderEmails(new Date(T0.getTime() + 5 * HOUR));
    assert.equal(calls.length, 2, 'and then it is done');
});

test('a reminder with no mail server yet is sent as soon as there is one', async (t) => {
    const { schedule } = await world();
    const calls = mailer(t, NO_SERVER, NO_SERVER, OK);

    await runScheduleReminderEmails(T0);
    await runScheduleReminderEmails(new Date(T0.getTime() + 15 * 60 * 1000));
    assert.equal((await reload(schedule)).lastNotifiedForDate, null, 'nothing recorded while it cannot be sent');
    assert.equal(calls.length, 2, 'cheap to try again on every pass');

    await runScheduleReminderEmails(new Date(T0.getTime() + 30 * 60 * 1000));
    assert.equal(calls.length, 3);
    assert.equal((await reload(schedule)).lastNotifiedForDate.getTime(), DUE.getTime());
});

test('retries stop once the due date has passed', async (t) => {
    const { schedule } = await world();
    const calls = mailer(t, REJECTED, OK);

    await runScheduleReminderEmails(T0);
    await runScheduleReminderEmails(new Date(DUE.getTime() + 2 * HOUR));

    assert.equal(calls.length, 1);
    assert.equal((await reload(schedule)).lastNotifiedForDate, null);
});

test('a deleted next occurrence is marked done without an email', async (t) => {
    const { schedule } = await world();
    await Schedule.updateOne({ _id: schedule._id }, { occurrenceOverrides: [{ occurrenceDate: DUE, occurrenceCount: 1, skip: true }] });
    const calls = mailer(t, OK);

    await runScheduleReminderEmails(T0);

    assert.equal(calls.length, 0);
    assert.equal((await reload(schedule)).lastNotifiedForDate.getTime(), DUE.getTime());
});
