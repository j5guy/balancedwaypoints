const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

process.env.sessionSecret = process.env.sessionSecret || 'test-session-secret';

const User = require('../models/user');
const invoicesDb = require('../services/database/invoices');
const controller = require('../controllers/invoicesController');
const { derivedStatus } = require('../utils/invoiceMath');
const { todayInZone } = require('../utils/timezone');
const { fakeRes } = require('./helpers');
const db = require('./dbHelpers');

// An invoice's due date is a bare calendar day. Whether it is overdue depends on what day it is for the person
// looking (their time zone), not on the UTC clock, and a date that doesn't exist (2026-02-30) is refused instead of
// being stored as another day.

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(db.reset);

const invoiceDue = (dueDate, extra = {}) => ({
    status: 'sent', dueDate: new Date(dueDate), lines: [{ quantity: 1, unitPriceCents: 10000 }], payments: [], ...extra
});

test('due today is not overdue until the day is over where the person is', () => {
    const due = invoiceDue('2026-03-10T00:00:00.000Z');
    // 23:30 on March 10 in New York (EDT) is already 03:30 on March 11 in UTC.
    const lateEvening = new Date('2026-03-11T03:30:00.000Z');
    assert.equal(derivedStatus(due, todayInZone('America/New_York', lateEvening)), 'sent');
    assert.equal(derivedStatus(due, todayInZone('UTC', lateEvening)), 'overdue');

    // The next morning in New York it is overdue.
    assert.equal(derivedStatus(due, todayInZone('America/New_York', new Date('2026-03-11T14:00:00.000Z'))), 'overdue');
});

test('east of UTC an invoice turns overdue when the local day has changed, not when the UTC day does', () => {
    const due = invoiceDue('2026-03-10T00:00:00.000Z');
    // 14:00 UTC on March 10 is already 01:00 on March 11 in Sydney (AEDT).
    const instant = new Date('2026-03-10T14:00:00.000Z');
    assert.equal(derivedStatus(due, todayInZone('Australia/Sydney', instant)), 'overdue');
    assert.equal(derivedStatus(due, todayInZone('UTC', instant)), 'sent');
});

test('the other statuses are unaffected by the day passed in', () => {
    const today = todayInZone('America/New_York', new Date('2026-03-20T12:00:00.000Z'));
    assert.equal(derivedStatus(invoiceDue('2026-03-10T00:00:00.000Z', { status: 'draft' }), today), 'draft');
    assert.equal(derivedStatus(invoiceDue('2026-03-10T00:00:00.000Z', { status: 'void' }), today), 'void');
    assert.equal(derivedStatus(invoiceDue('2026-03-10T00:00:00.000Z', { payments: [{ amountCents: 10000 }] }), today), 'paid');
    assert.equal(derivedStatus(invoiceDue('2026-03-10T00:00:00.000Z', { payments: [{ amountCents: 4000 }] }), today), 'overdue');
    assert.equal(derivedStatus(invoiceDue('2026-03-25T00:00:00.000Z', { payments: [{ amountCents: 4000 }] }), today), 'partial');
    assert.equal(derivedStatus({ ...invoiceDue('2026-03-10T00:00:00.000Z'), dueDate: null }, today), 'sent');
    assert.equal(derivedStatus(invoiceDue('2026-03-10T00:00:00.000Z', { payments: [{ amountCents: 4000 }] })), 'overdue', 'no day given: the UTC day, as before');
});

const call = async (fn, owner, { params = {}, body = {}, query = {} } = {}) => {
    const res = fakeRes();
    res.end = () => res;
    await fn({ params, body, query, session: { userId: owner } }, res);
    return res;
};

async function ownerIn(timezone) {
    const id = db.newOwner();
    await User.collection.insertOne({ _id: id, email: `u${id}@example.test`, displayName: 'Tester', preferences: timezone ? { timezone } : {} });
    return id;
}

let seq = 0;
const makeInvoice = (owner, dueDate) => invoicesDb.create({
    owner, customer: new mongoose.Types.ObjectId(), number: `INV-${++seq}`, status: 'sent', issueDate: new Date('2026-03-01'),
    dueDate: new Date(dueDate), lines: [{ description: 'Work', quantity: 1, unitPriceCents: 10000 }]
});

test('the API judges "overdue" by the viewer\'s own time zone, in the detail and in the list filter', async (t) => {
    const newYork = await ownerIn('America/New_York');
    const auckland = await ownerIn('Pacific/Auckland');
    const nyInvoice = await makeInvoice(newYork, '2026-03-10T00:00:00.000Z');
    const nzInvoice = await makeInvoice(auckland, '2026-03-10T00:00:00.000Z');

    // 03:30 UTC on March 11: still the evening of March 10 in New York, already the afternoon of March 11 in Auckland.
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-03-11T03:30:00.000Z') });

    const ny = await call(controller.get, newYork, { params: { id: String(nyInvoice._id) } });
    assert.equal(ny.body.status, 'sent');
    const nz = await call(controller.get, auckland, { params: { id: String(nzInvoice._id) } });
    assert.equal(nz.body.status, 'overdue');

    const nyOverdue = await call(controller.list, newYork, { query: { status: 'overdue' } });
    assert.equal(nyOverdue.body.invoices ? nyOverdue.body.invoices.length : nyOverdue.body.length, 0);
    const nzOverdue = await call(controller.list, auckland, { query: { status: 'overdue' } });
    assert.equal(nzOverdue.body.invoices ? nzOverdue.body.invoices.length : nzOverdue.body.length, 1);
});

test('a date that does not exist is a 400 on issueDate, dueDate and a payment date', async () => {
    const owner = await ownerIn(null);
    const customer = new mongoose.Types.ObjectId();
    await mongoose.connection.collection('customers').insertOne({ _id: customer, owner, name: 'Acme' });
    const body = (extra) => ({ customer: String(customer), lines: [{ description: 'Work', quantity: 1, unitPriceCents: 10000 }], issueDate: '2026-03-01', ...extra });

    for (const bad of ['2026-02-30', '2026-02-31', '2027-02-29', '2026-04-31', '2026-13-01', '2026-00-10', '2026-01-00']) {
        const issue = await call(controller.create, owner, { body: body({ issueDate: bad }) });
        assert.equal(issue.statusCode, 400, `issueDate ${bad}`);
        assert.match(issue.body.error, /issueDate/);
        const due = await call(controller.create, owner, { body: body({ dueDate: bad }) });
        assert.equal(due.statusCode, 400, `dueDate ${bad}`);
        assert.match(due.body.error, /dueDate/);
    }

    const sent = await makeInvoice(owner, '2026-03-30T00:00:00.000Z');
    const payment = await call(controller.addPayment, owner, {
        params: { id: String(sent._id) }, body: { date: '2026-02-30', amountCents: 1000, method: 'check' }
    });
    assert.equal(payment.statusCode, 400);
    assert.match(payment.body.error, /date/);
});

test('real days, including a leap day, are stored as that day', async () => {
    const owner = await ownerIn(null);
    const customer = new mongoose.Types.ObjectId();
    await mongoose.connection.collection('customers').insertOne({ _id: customer, owner, name: 'Acme' });
    const res = await call(controller.create, owner, {
        body: { customer: String(customer), lines: [{ description: 'Work', quantity: 1, unitPriceCents: 10000 }], issueDate: '2028-02-29', dueDate: '2026-02-28' }
    });
    assert.equal(res.statusCode, 201);
    assert.equal(new Date(res.body.issueDate).toISOString(), '2028-02-29T00:00:00.000Z');
    assert.equal(new Date(res.body.dueDate).toISOString(), '2026-02-28T00:00:00.000Z');
});
