const mongoose = require('mongoose');
const invoicesDb = require('../services/database/invoices');
const customersDb = require('../services/database/customers');
const entitiesDb = require('../services/database/entities');
const categoriesDb = require('../services/database/categories');
const projectsDb = require('../services/database/projects');
const accountsDb = require('../services/database/accounts');
const transactionsDb = require('../services/database/transactions');
const usersDb = require('../services/database/users');
const { sendMailAsUser } = require('../services/mail/userMailer');
const invoiceEmail = require('../services/mail/invoiceEmail');
const { PAYMENT_METHODS } = require('../models/invoice');
const { lineTotalCents, totalCents, paidCents, balanceCents, derivedStatus } = require('../utils/invoiceMath');
const { todayInZone, toCalendarDate } = require('../utils/timezone');
const timezoneSettings = require('../services/settings/timezone');

const MAX_LINES = 100;
const MAX_DESCRIPTION = 200;
const MAX_NOTES = 2000;
const MAX_NUMBER = 30;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isId = (v) => mongoose.isValidObjectId(v);
const CHANGED = 'This invoice was changed by another request while you were working on it. Reload and try again.';

const refOf = (doc) => (doc && doc._id ? { id: doc._id, name: doc.name } : null);

// Today's calendar day for the person making the request: their own time zone if they set one, else the instance's.
// A due date is a bare day, so "overdue" has to be decided by what day it is where they are, not by the UTC clock
// (which is already tomorrow for a US household in the evening). Looked up once per request.
async function todayFor(req) {
    if (!req.invoiceToday) {
        let user = null;
        try {
            user = await usersDb.findById(req.session.userId);
        } catch (err) {
            // an unreadable user just means the instance default applies
        }
        req.invoiceToday = todayInZone(timezoneSettings.resolveTimezone(user && user.preferences && user.preferences.timezone));
    }
    return req.invoiceToday;
}

function serialize(inv, today) {
    return {
        id: inv._id,
        number: inv.number,
        status: derivedStatus(inv, today),
        storedStatus: inv.status,
        entity: refOf(inv.entity),
        customer: inv.customer && inv.customer._id
            ? { id: inv.customer._id, name: inv.customer.name, email: inv.customer.email }
            : null,
        issueDate: inv.issueDate,
        dueDate: inv.dueDate,
        lines: inv.lines.map((l) => ({
            description: l.description,
            quantity: l.quantity,
            unitPriceCents: l.unitPriceCents,
            totalCents: lineTotalCents(l),
            category: refOf(l.category),
            project: refOf(l.project)
        })),
        payments: inv.payments.map((p) => ({
            id: p._id,
            date: p.date,
            amountCents: p.amountCents,
            method: p.method,
            // null when unlinked, or when the linked register transaction has
            // since been deleted (then `transactionRemoved` is true).
            transaction: p.transaction && p.transaction._id
                ? { id: p.transaction._id, date: p.transaction.date, amountCents: p.transaction.amountCents }
                : null,
            transactionRemoved: !!p.transaction && !p.transaction._id
        })),
        totalCents: totalCents(inv),
        paidCents: paidCents(inv),
        balanceCents: balanceCents(inv),
        notes: inv.notes,
        sentAt: inv.sentAt
    };
}

// YYYY-MM-DD only, and a day that exists: new Date('2026-02-30') is March 2 in V8, so a typo would silently be
// stored as a different day. toCalendarDate round-trips the string and refuses it.
function parseDate(value) {
    if (typeof value !== 'string' || !DATE_RE.test(value)) return null;
    return toCalendarDate(value);
}

// Validates the editable fields of an invoice. Returns { data } holding only
// what was submitted (everything is required when `requireAll`), or { error }.
// Every reference (customer, entity, line category/project) must be the
// caller's own.
async function parseFields(body, ownerId, { requireAll }) {
    const b = body || {};
    const data = {};

    if (b.customer !== undefined || requireAll) {
        if (!isId(b.customer) || !(await customersDb.findById(b.customer, ownerId))) return { error: 'Choose a customer' };
        data.customer = b.customer;
    }
    if (b.entity !== undefined) {
        if (b.entity === null || b.entity === '') data.entity = null;
        else if (!isId(b.entity) || !(await entitiesDb.findById(b.entity, ownerId))) return { error: 'Unknown entity' };
        else data.entity = b.entity;
    }
    if (b.issueDate !== undefined || requireAll) {
        const d = parseDate(b.issueDate);
        if (!d) return { error: 'issueDate must be a YYYY-MM-DD date' };
        data.issueDate = d;
    }
    if (b.dueDate !== undefined) {
        if (b.dueDate === null || b.dueDate === '') data.dueDate = null;
        else {
            const d = parseDate(b.dueDate);
            if (!d) return { error: 'dueDate must be a YYYY-MM-DD date' };
            data.dueDate = d;
        }
    }
    if (b.notes !== undefined) {
        const notes = String(b.notes);
        if (notes.length > MAX_NOTES) return { error: `notes must be ${MAX_NOTES} characters or fewer` };
        data.notes = notes;
    }
    if (b.lines !== undefined || requireAll) {
        if (!Array.isArray(b.lines) || b.lines.length < 1 || b.lines.length > MAX_LINES) return { error: `An invoice needs 1 to ${MAX_LINES} lines` };
        const lines = [];
        for (const raw of b.lines) {
            const description = String((raw && raw.description) || '').trim();
            const quantity = Number(raw && raw.quantity);
            const unitPriceCents = Number(raw && raw.unitPriceCents);
            if (!description) return { error: 'Every line needs a description' };
            if (description.length > MAX_DESCRIPTION) return { error: `A line description must be ${MAX_DESCRIPTION} characters or fewer` };
            if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1e6) return { error: 'Quantity must be a positive number' };
            if (!Number.isInteger(unitPriceCents) || Math.abs(unitPriceCents) > 1e10) return { error: 'Price must be an amount in whole cents' };
            if (raw.category) {
                if (!isId(raw.category) || !(await categoriesDb.findById(raw.category, ownerId))) return { error: 'Unknown category on a line' };
            }
            if (raw.project) {
                if (!isId(raw.project) || !(await projectsDb.allOwnedBy([raw.project], ownerId))) return { error: 'Unknown project on a line' };
            }
            lines.push({ description, quantity, unitPriceCents, category: raw.category || null, project: raw.project || null });
        }
        data.lines = lines;
    }
    return { data };
}

async function list(req, res) {
    const { status, entity, customer } = req.query;
    const items = await invoicesDb.list(req.session.userId, {
        entity: isId(entity) ? entity : undefined,
        customer: isId(customer) ? customer : undefined
    });
    const today = await todayFor(req);
    const serialized = items.map((inv) => serialize(inv, today)).filter((i) => !status || i.status === status);
    res.json({ invoices: serialized });
}

async function get(req, res) {
    if (!isId(req.params.id)) return res.status(404).json({ error: 'Not found' });
    const invoice = await invoicesDb.findById(req.params.id, req.session.userId);
    if (!invoice) return res.status(404).json({ error: 'Not found' });
    res.json(serialize(invoice, await todayFor(req)));
}

async function nextNumber(req, res) {
    res.json({ number: await invoicesDb.nextNumber(req.session.userId) });
}

async function create(req, res) {
    const ownerId = req.session.userId;
    const parsed = await parseFields(req.body, ownerId, { requireAll: true });
    if (parsed.error) return res.status(400).json({ error: parsed.error });

    const customNumber = String((req.body || {}).number || '').trim();
    if (customNumber.length > MAX_NUMBER) return res.status(400).json({ error: `number must be ${MAX_NUMBER} characters or fewer` });

    // A generated number can collide with a concurrent create — regenerate and
    // retry; a number the caller chose just reports the conflict.
    for (let attempt = 0; attempt < 3; attempt++) {
        const number = customNumber || await invoicesDb.nextNumber(ownerId);
        try {
            const invoice = await invoicesDb.create({ owner: ownerId, number, status: 'draft', ...parsed.data });
            return res.status(201).json(serialize(invoice, await todayFor(req)));
        } catch (err) {
            if (err.code !== 11000) throw err;
            if (customNumber) return res.status(409).json({ error: 'An invoice with that number already exists' });
        }
    }
    res.status(409).json({ error: 'Could not allocate an invoice number, try again' });
}

async function update(req, res) {
    const ownerId = req.session.userId;
    if (!isId(req.params.id)) return res.status(404).json({ error: 'Not found' });
    const existing = await invoicesDb.findById(req.params.id, ownerId);
    if (!existing) return res.status(404).json({ error: 'Not found' });
    if (existing.status === 'void') return res.status(400).json({ error: 'A void invoice cannot be edited' });

    const parsed = await parseFields(req.body, ownerId, { requireAll: false });
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    const data = parsed.data;

    // Once money has been recorded against it, what was billed (and to whom,
    // for which books) is fixed. Dates and notes can still change.
    if (existing.payments.length && (data.lines !== undefined || data.customer !== undefined || data.entity !== undefined)) {
        return res.status(400).json({ error: 'This invoice has payments. Remove them before changing its lines, customer or entity.' });
    }

    if ((req.body || {}).number !== undefined) {
        const number = String(req.body.number).trim();
        if (!number || number.length > MAX_NUMBER) return res.status(400).json({ error: 'number is required' });
        data.number = number;
    }

    // Changing what was billed is only allowed while there are no payments, so that write is conditional on nothing
    // having been written since the read above (a payment recorded in between bumps rev).
    const billing = data.lines !== undefined || data.customer !== undefined || data.entity !== undefined;
    try {
        const invoice = await invoicesDb.update(req.params.id, data, ownerId, billing ? { ifRev: existing.rev } : {});
        if (!invoice) return res.status(409).json({ error: CHANGED });
        res.json(serialize(invoice, await todayFor(req)));
    } catch (err) {
        if (err.code === 11000) return res.status(409).json({ error: 'An invoice with that number already exists' });
        throw err;
    }
}

// Marks a draft as sent (its numbers are now what the customer was told) and,
// if asked, emails it through the caller's own mail server. Can also be used
// on an already-sent invoice just to email it again. Marking sent never
// depends on the email succeeding: the response says whether it went out.
async function send(req, res) {
    const ownerId = req.session.userId;
    if (!isId(req.params.id)) return res.status(404).json({ error: 'Not found' });
    let invoice = await invoicesDb.findById(req.params.id, ownerId);
    if (!invoice) return res.status(404).json({ error: 'Not found' });
    if (invoice.status === 'void') return res.status(400).json({ error: 'A void invoice cannot be sent' });

    if (invoice.status === 'draft') {
        if (totalCents(invoice) <= 0) return res.status(400).json({ error: 'Add at least one billable line before sending' });
        invoice = await invoicesDb.update(invoice._id, { status: 'sent', sentAt: new Date() }, ownerId);
    }

    let emailed = false;
    let emailError = null;
    if ((req.body || {}).email) {
        const email = invoice.customer && invoice.customer.email;
        if (!email) {
            emailError = 'This customer has no email address.';
        } else {
            const user = await usersDb.findById(ownerId);
            const fromName = (invoice.entity && invoice.entity.name) || (user && (user.displayName || user.email));
            const { subject, html } = invoiceEmail(invoice, fromName);
            emailed = await sendMailAsUser(user, { subject, html, to: email });
            if (!emailed) emailError = 'The email could not be sent. Check your outgoing mail server under My Account.';
        }
    }
    res.json({ invoice: serialize(invoice, await todayFor(req)), emailed, emailError });
}

async function voidInvoice(req, res) {
    const ownerId = req.session.userId;
    if (!isId(req.params.id)) return res.status(404).json({ error: 'Not found' });
    const invoice = await invoicesDb.findById(req.params.id, ownerId);
    if (!invoice) return res.status(404).json({ error: 'Not found' });
    if (invoice.payments.length) return res.status(400).json({ error: 'Remove the payments before voiding this invoice.' });
    // Conditional on no payment having arrived since the read above.
    const updated = await invoicesDb.update(invoice._id, { status: 'void' }, ownerId, { ifRev: invoice.rev });
    if (!updated) return res.status(409).json({ error: CHANGED });
    res.json(serialize(updated, await todayFor(req)));
}

// Only a draft (never sent) or a void invoice with no payments can be deleted;
// anything the customer may hold a copy of is voided instead.
async function remove(req, res) {
    const ownerId = req.session.userId;
    if (!isId(req.params.id)) return res.status(404).json({ error: 'Not found' });
    const invoice = await invoicesDb.findById(req.params.id, ownerId);
    if (!invoice) return res.status(404).json({ error: 'Not found' });
    if (invoice.status === 'sent') return res.status(400).json({ error: 'A sent invoice cannot be deleted. Void it instead.' });
    if (invoice.payments.length) return res.status(400).json({ error: 'Remove the payments first.' });
    await invoicesDb.remove(invoice._id, ownerId);
    res.status(204).end();
}

// A new draft with the same customer, entity and lines, dated today.
async function duplicate(req, res) {
    const ownerId = req.session.userId;
    if (!isId(req.params.id)) return res.status(404).json({ error: 'Not found' });
    const source = await invoicesDb.findById(req.params.id, ownerId);
    if (!source) return res.status(404).json({ error: 'Not found' });

    const today = new Date(new Date().toISOString().slice(0, 10));
    const gapMs = source.dueDate ? new Date(source.dueDate) - new Date(source.issueDate) : null;
    for (let attempt = 0; attempt < 3; attempt++) {
        try {
            const invoice = await invoicesDb.create({
                owner: ownerId,
                number: await invoicesDb.nextNumber(ownerId),
                status: 'draft',
                customer: source.customer._id,
                entity: source.entity ? source.entity._id : null,
                issueDate: today,
                dueDate: gapMs === null ? null : new Date(today.getTime() + gapMs),
                notes: source.notes,
                lines: source.lines.map((l) => ({
                    description: l.description,
                    quantity: l.quantity,
                    unitPriceCents: l.unitPriceCents,
                    category: l.category ? l.category._id : null,
                    project: l.project ? l.project._id : null
                }))
            });
            return res.status(201).json(serialize(invoice, await todayFor(req)));
        } catch (err) {
            if (err.code !== 11000) throw err;
        }
    }
    res.status(409).json({ error: 'Could not allocate an invoice number, try again' });
}

// Deposits in the register that could be the payment for this invoice: money
// in, not a transfer, in one of the invoice entity's accounts (any account if
// the invoice has no entity), with some of its amount not already claimed by a
// payment. Closest to the balance due first.
async function paymentCandidates(req, res) {
    const ownerId = req.session.userId;
    if (!isId(req.params.id)) return res.status(404).json({ error: 'Not found' });
    const invoice = await invoicesDb.findById(req.params.id, ownerId);
    if (!invoice) return res.status(404).json({ error: 'Not found' });

    const [accounts, linkedIds] = await Promise.all([accountsDb.list(ownerId), invoicesDb.linkedTransactionIds(ownerId)]);
    const accountById = new Map(accounts.map((a) => [String(a._id), a]));
    const allowed = new Set(accounts
        .filter((a) => !invoice.entity || String(a.entity) === String(invoice.entity._id))
        .map((a) => String(a._id)));

    const from = new Date(new Date(invoice.issueDate).getTime() - 7 * 86400000).toISOString();
    const transactions = await transactionsDb.list(ownerId, { from, sort: 'oldest' });
    const balance = balanceCents(invoice);

    const candidates = [];
    for (const t of transactions) {
        if (t.amountCents <= 0 || t.transferId || t.transferAccount) continue;
        if (!allowed.has(String(t.account))) continue;
        let remaining = t.amountCents;
        if (linkedIds.has(String(t._id))) remaining -= await invoicesDb.linkedCentsForTransaction(t._id, ownerId);
        if (remaining <= 0) continue;
        candidates.push({
            id: t._id,
            date: t.date,
            account: accountById.get(String(t.account)).name,
            payee: t.payee ? t.payee.name : '',
            amountCents: t.amountCents,
            remainingCents: remaining
        });
    }
    candidates.sort((a, b) => Math.abs(a.remainingCents - balance) - Math.abs(b.remainingCents - balance) || new Date(b.date) - new Date(a.date));
    res.json({ candidates: candidates.slice(0, 50) });
}

// Records money received. Never touches the register: either it is linked to a
// deposit that is already there, or it is recorded here only. Overpaying is
// rejected so the balance never goes negative.
async function addPayment(req, res) {
    const ownerId = req.session.userId;
    if (!isId(req.params.id)) return res.status(404).json({ error: 'Not found' });

    const b = req.body || {};
    const date = parseDate(b.date);
    const amountCents = Number(b.amountCents);
    const method = b.method || 'other';
    if (!date) return res.status(400).json({ error: 'date must be a YYYY-MM-DD date' });
    if (!Number.isInteger(amountCents) || amountCents <= 0) return res.status(400).json({ error: 'amount must be greater than zero' });
    if (!PAYMENT_METHODS.includes(method)) return res.status(400).json({ error: 'Invalid payment method' });
    if (b.transaction && !isId(b.transaction)) return res.status(400).json({ error: 'Unknown transaction' });

    // The rules below are checked on a copy of the invoice, and the write only happens if that copy is still
    // current (ifRev). If another request got in first (a double click, a second tab, a void), read again and
    // re-check against the new state: the second payment then fails with "more than the balance due" instead of
    // overpaying the invoice.
    for (let attempt = 0; attempt < 3; attempt++) {
        const invoice = await invoicesDb.findById(req.params.id, ownerId);
        if (!invoice) return res.status(404).json({ error: 'Not found' });
        if (invoice.status !== 'sent') return res.status(400).json({ error: 'Payments can only be recorded on a sent invoice' });
        if (amountCents > balanceCents(invoice)) return res.status(400).json({ error: 'That is more than the balance due' });

        let transaction = null;
        if (b.transaction) {
            transaction = await transactionsDb.findById(b.transaction, ownerId);
            if (!transaction) return res.status(400).json({ error: 'Unknown transaction' });
            if (transaction.amountCents <= 0 || transaction.transferId || transaction.transferAccount) return res.status(400).json({ error: 'Only a deposit can be linked to a payment' });
            if (invoice.entity) {
                const account = await accountsDb.findById(transaction.account, ownerId);
                if (!account || String(account.entity) !== String(invoice.entity._id)) {
                    return res.status(400).json({ error: "That deposit is not in one of this invoice's entity's accounts" });
                }
            }
            const alreadyLinked = await invoicesDb.linkedCentsForTransaction(transaction._id, ownerId);
            if (alreadyLinked + amountCents > transaction.amountCents) return res.status(400).json({ error: 'That is more than is left on that deposit' });
        }

        const payment = { _id: new mongoose.Types.ObjectId(), date, amountCents, method, transaction: transaction ? transaction._id : null };
        const updated = await invoicesDb.addPayment(invoice._id, payment, ownerId, { ifRev: invoice.rev });
        if (!updated) continue;

        // A deposit can back payments on several invoices, which rev (per invoice) can't order. So check the deposit
        // after writing: every payment on it is counted, and if they now exceed it this one is taken back. Two
        // payments racing for the last of a deposit can both be taken back (try again), but never both kept.
        if (transaction && await invoicesDb.linkedCentsForTransaction(transaction._id, ownerId) > transaction.amountCents) {
            await invoicesDb.removePayment(invoice._id, payment._id, ownerId);
            return res.status(400).json({ error: 'That is more than is left on that deposit' });
        }
        return res.status(201).json(serialize(updated, await todayFor(req)));
    }
    res.status(409).json({ error: CHANGED });
}

async function removePayment(req, res) {
    const ownerId = req.session.userId;
    if (!isId(req.params.id) || !isId(req.params.paymentId)) return res.status(404).json({ error: 'Not found' });
    const invoice = await invoicesDb.findById(req.params.id, ownerId);
    if (!invoice) return res.status(404).json({ error: 'Not found' });
    const updated = await invoicesDb.removePayment(invoice._id, req.params.paymentId, ownerId);
    res.json(serialize(updated, await todayFor(req)));
}

// A clean, print-friendly page (use the browser's Save as PDF). A page route
// rather than an API one — mounted in routes/pages.js.
async function printPage(req, res) {
    const ownerId = req.session.userId;
    if (!isId(req.params.id)) return res.status(404).render('error', { message: 'Invoice not found' });
    const invoice = await invoicesDb.findById(req.params.id, ownerId);
    if (!invoice) return res.status(404).render('error', { message: 'Invoice not found' });
    const user = await usersDb.findById(ownerId);
    res.render('business/invoicePrint', {
        title: `Invoice ${invoice.number}`,
        invoice: serialize(invoice, todayInZone(timezoneSettings.resolveTimezone(user && user.preferences && user.preferences.timezone))),
        fromName: (invoice.entity && invoice.entity.name) || (user && (user.displayName || user.email)) || ''
    });
}

module.exports = {
    list, get, nextNumber, create, update, send, voidInvoice, remove, duplicate,
    paymentCandidates, addPayment, removePayment, printPage
};
