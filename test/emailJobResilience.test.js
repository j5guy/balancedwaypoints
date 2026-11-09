const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const nodemailer = require('nodemailer');

process.env.sessionSecret = process.env.sessionSecret || 'test-session-secret';

// The weekly job takes the report builder as a function export, so the fake goes into the module cache before the job loads.
const reportPath = require.resolve('../services/mail/weeklyReportEmail');
require(reportPath);
const reports = { failFor: new Set(), built: [] };
require.cache[reportPath].exports = async (userId) => {
    reports.built.push(String(userId));
    if (reports.failFor.has(String(userId))) throw new Error('report failed');
    return { subject: 'Weekly', html: '<p>report</p>' };
};

const Account = require('../models/account');
const Schedule = require('../models/schedule');
const User = require('../models/user');
const usersDb = require('../services/database/users');
const userMailer = require('../services/mail/userMailer');
const systemMailer = require('../services/mail/systemMailer');
const runScheduleReminderEmails = require('../services/jobs/scheduleReminderEmailJob');
const runWeeklyReportEmails = require('../services/jobs/weeklyReportEmailJob');
const { stub } = require('./helpers');
const db = require('./dbHelpers');

// One failure must not stop the rest of a pass, a pass must not overlap the next one, and a real send must not wait
// minutes on a dead mail server.

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(() => {
    reports.failFor.clear();
    reports.built.length = 0;
    return db.reset();
});

const DUE = new Date('2030-03-01T00:00:00.000Z');
const T0 = new Date('2030-02-27T00:00:00.000Z');
const monthly = { kind: 'interval', unit: 'months', interval: 1 };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function household(n, { weekly = false } = {}) {
    const people = [];
    for (let i = 0; i < n; i++) {
        const owner = db.newOwner();
        await User.collection.insertOne({
            _id: owner, email: `u${i}@example.test`, displayName: `U${i}`, preferences: weekly ? { weeklyReportEmail: true } : {}
        });
        const account = await Account.create({ owner, name: 'Checking' });
        const schedule = await Schedule.create({
            owner, name: `Bill ${i}`, account: account._id, amountCents: -1000, frequency: monthly, nextDate: DUE, notifyByEmail: true, reminderDaysBefore: 3650
        });
        people.push({ owner, schedule });
    }
    return people;
}

function mailer(t, { delayMs = 0 } = {}) {
    const sent = [];
    const send = async (user) => { sent.push(String(user._id)); if (delayMs) await sleep(delayMs); return { ok: true }; };
    stub(t, userMailer, 'sendMailAsUserDetailed', send);
    stub(t, userMailer, 'sendMailAsUser', async (user) => (await send(user)).ok);
    return sent;
}

test('a schedule that throws does not stop the reminders behind it, and it is not first in line forever', async (t) => {
    const [first, second] = await household(2);
    const sent = mailer(t);
    const realFind = usersDb.findById;
    stub(t, usersDb, 'findById', async (id) => {
        if (String(id) === String(first.owner)) throw new Error('database hiccup');
        return realFind.call(usersDb, id);
    });

    await runScheduleReminderEmails(T0);

    assert.deepEqual(sent, [String(second.owner)]);
    assert.ok((await Schedule.findById(first.schedule._id)).lastNotifyAttemptAt, 'the failing one waits an hour instead of blocking every pass');
    assert.equal((await Schedule.findById(second.schedule._id)).lastNotifiedForDate.getTime(), DUE.getTime());
});

test('two overlapping reminder passes send one email per schedule', async (t) => {
    await household(3);
    const sent = mailer(t, { delayMs: 40 });

    await Promise.all([runScheduleReminderEmails(T0), runScheduleReminderEmails(T0)]);

    assert.equal(sent.length, 3);
    assert.equal(new Set(sent).size, 3);
});

test('after a pass finishes, the next one runs', async (t) => {
    const [only] = await household(1);
    const sent = mailer(t);
    await runScheduleReminderEmails(T0);
    await Schedule.updateOne({ _id: only.schedule._id }, { lastNotifiedForDate: null });

    await runScheduleReminderEmails(T0);

    assert.equal(sent.length, 2);
});

test('a pass that throws releases the guard', async (t) => {
    await household(1);
    mailer(t);
    const realFindNotifiable = require('../services/database/schedules').findNotifiable;
    const schedulesDb = require('../services/database/schedules');
    stub(t, schedulesDb, 'findNotifiable', async () => { throw new Error('database down'); });
    await assert.rejects(runScheduleReminderEmails(T0), /database down/);
    schedulesDb.findNotifiable = realFindNotifiable;

    const sent = mailer(t);
    await runScheduleReminderEmails(T0);
    assert.equal(sent.length, 1);
});

test('a weekly report that fails for one person does not stop the others', async (t) => {
    const people = await household(3, { weekly: true });
    const sent = mailer(t);
    reports.failFor.add(String(people[0].owner));

    await runWeeklyReportEmails();

    assert.deepEqual(reports.built.sort(), people.map((p) => String(p.owner)).sort());
    assert.deepEqual(sent.sort(), [String(people[1].owner), String(people[2].owner)].sort());
});

test('two overlapping weekly passes send one report per person', async (t) => {
    await household(3, { weekly: true });
    const sent = mailer(t, { delayMs: 40 });

    await Promise.all([runWeeklyReportEmails(), runWeeklyReportEmails()]);

    assert.equal(sent.length, 3);
    assert.equal(new Set(sent).size, 3);
});

test('real sends give up on a dead mail server in seconds, not minutes', async (t) => {
    const seen = [];
    stub(t, nodemailer, 'createTransport', (options) => {
        seen.push(options);
        return { sendMail: async () => ({}), close() {} };
    });

    // Someone's own server.
    const own = userMailer.buildTransporterOptions({ host: 'smtp.example.com', port: 587, user: 'u', pass: 'p' });
    assert.deepEqual([own.connectionTimeout, own.greetingTimeout, own.socketTimeout], [10000, 10000, 30000]);

    // The site's server (from the environment, so no address lookup is involved).
    const keep = { host: process.env.SMTP_HOST, from: process.env.MAIL_FROM };
    process.env.SMTP_HOST = 'mail.example.test';
    process.env.MAIL_FROM = 'bw@example.test';
    t.after(() => {
        if (keep.host === undefined) delete process.env.SMTP_HOST; else process.env.SMTP_HOST = keep.host;
        if (keep.from === undefined) delete process.env.MAIL_FROM; else process.env.MAIL_FROM = keep.from;
    });
    const result = await systemMailer.sendSystemMailDetailed({ to: 'a@example.test', subject: 's', html: '<p>x</p>' });
    assert.equal(result.ok, true);
    const [site] = seen;
    assert.deepEqual([site.connectionTimeout, site.greetingTimeout, site.socketTimeout], [10000, 10000, 30000]);
});
