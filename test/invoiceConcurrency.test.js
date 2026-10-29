const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Account = require('../models/account');
const Invoice = require('../models/invoice');
const Transaction = require('../models/transaction');
const invoicesDb = require('../services/database/invoices');
const controller = require('../controllers/invoicesController');
const { totalCents, paidCents } = require('../utils/invoiceMath');
const { fakeRes } = require('./helpers');
const db = require('./dbHelpers');

// Invoice money rules held up against requests that overlap: two payments for a balance that fits one, a void or
// a change of lines racing a payment, and one deposit claimed by two invoices.

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(db.reset);

const call = async (fn, owner, { params = {}, body = {} } = {}) => {
    const res = fakeRes();
    res.end = () => res;
    await fn({ params, body, session: { userId: owner } }, res);
    return res;
};

let seq = 0;
const makeInvoice = (owner, extra = {}) => invoicesDb.create({
    owner, customer: new mongoose.Types.ObjectId(), number: `INV-${++seq}`, status: 'sent', issueDate: new Date('2026-03-01'),
    lines: [{ description: 'Work', quantity: 1, unitPriceCents: 10000 }], ...extra
});
const pay = (owner, invoice, amountCents, extra = {}) => call(controller.addPayment, owner, {
    params: { id: String(invoice._id) }, body: { date: '2026-03-10', amountCents, method: 'check', ...extra }
});
const reload = (invoice) => invoicesDb.findById(invoice._id, invoice.owner);

test('two payments that each fit but not together: exactly one is recorded', async () => {
    const owner = db.newOwner();
    const invoice = await makeInvoice(owner);

    const results = await Promise.all([pay(owner, invoice, 6000), pay(owner, invoice, 6000)]);

    assert.deepEqual(results.map((r) => r.statusCode).sort(), [201, 400]);
    assert.match(results.find((r) => r.statusCode === 400).body.error, /more than the balance due/);
    const after = await reload(invoice);
    assert.equal(after.payments.length, 1);
    assert.equal(paidCents(after), 6000);
});

test('many identical payments in a row never overpay the invoice', async () => {
    const owner = db.newOwner();
    const invoice = await makeInvoice(owner);

    await Promise.all(Array.from({ length: 6 }, () => pay(owner, invoice, 4000)));

    const after = await reload(invoice);
    assert.ok(paidCents(after) <= totalCents(after));
    assert.equal(after.payments.length, 2);
});

test('a write made on a stale copy of the invoice is refused', async () => {
    const owner = db.newOwner();
    const invoice = await makeInvoice(owner);
    const stale = invoice.rev;
    await invoicesDb.addPayment(invoice._id, { date: new Date(), amountCents: 100 }, owner, { ifRev: stale });

    assert.equal(await invoicesDb.addPayment(invoice._id, { date: new Date(), amountCents: 100 }, owner, { ifRev: stale }), null);
    assert.equal(await invoicesDb.update(invoice._id, { status: 'void' }, owner, { ifRev: stale }), null);
    assert.equal((await reload(invoice)).payments.length, 1);
});

test('an invoice saved before rev existed can still be paid and voided', async () => {
    const owner = db.newOwner();
    const invoice = await makeInvoice(owner);
    await Invoice.collection.updateOne({ _id: invoice._id }, { $unset: { rev: '' } });

    assert.equal((await pay(owner, invoice, 1000)).statusCode, 201);
    await Invoice.collection.updateOne({ _id: invoice._id }, { $unset: { rev: '' }, $set: { payments: [] } });
    assert.equal((await call(controller.voidInvoice, owner, { params: { id: String(invoice._id) } })).statusCode, 200);
});

test('voiding and paying at the same time never leaves a payment on a void invoice', async () => {
    for (let i = 0; i < 5; i++) {
        const owner = db.newOwner();
        const invoice = await makeInvoice(owner);
        await Promise.all([
            pay(owner, invoice, 5000),
            call(controller.voidInvoice, owner, { params: { id: String(invoice._id) } })
        ]);
        const after = await reload(invoice);
        assert.ok(!(after.status === 'void' && after.payments.length > 0), `void with ${after.payments.length} payment(s)`);
    }
});

test('changing the lines while a payment is recorded never leaves a payment above the new total', async () => {
    for (let i = 0; i < 5; i++) {
        const owner = db.newOwner();
        const invoice = await makeInvoice(owner);
        await Promise.all([
            pay(owner, invoice, 8000),
            call(controller.update, owner, { params: { id: String(invoice._id) }, body: { lines: [{ description: 'Less', quantity: 1, unitPriceCents: 5000 }] } })
        ]);
        const after = await reload(invoice);
        assert.ok(paidCents(after) <= totalCents(after), `paid ${paidCents(after)} of ${totalCents(after)}`);
    }
});

test('one deposit cannot be claimed in full by two invoices at once', async () => {
    const owner = db.newOwner();
    const account = await Account.create({ owner, name: 'Business checking' });
    const deposit = await Transaction.create({ owner, account: account._id, date: new Date('2026-03-09'), amountCents: 10000, cleared: 'cleared' });
    const [a, b] = [await makeInvoice(owner), await makeInvoice(owner)];

    const results = await Promise.all([pay(owner, a, 10000, { transaction: String(deposit._id) }), pay(owner, b, 10000, { transaction: String(deposit._id) })]);

    assert.ok(results.filter((r) => r.statusCode === 201).length <= 1);
    assert.ok(await invoicesDb.linkedCentsForTransaction(deposit._id, owner) <= 10000);
});

test('a deposit with room for both is shared by two invoices', async () => {
    const owner = db.newOwner();
    const account = await Account.create({ owner, name: 'Business checking' });
    const deposit = await Transaction.create({ owner, account: account._id, date: new Date('2026-03-09'), amountCents: 10000, cleared: 'cleared' });
    const [a, b] = [await makeInvoice(owner), await makeInvoice(owner)];

    assert.equal((await pay(owner, a, 4000, { transaction: String(deposit._id) })).statusCode, 201);
    assert.equal((await pay(owner, b, 6000, { transaction: String(deposit._id) })).statusCode, 201);
    assert.equal((await pay(owner, a, 1000, { transaction: String(deposit._id) })).statusCode, 400);
});
