const Invoice = require('../../models/invoice');
require('../../models/customer');
require('../../models/entity');
const { encrypt, decrypt } = require('../../utils/secretCrypto');
const { decorate: decorateCustomer } = require('./customers');

const populateOpts = ['customer', 'entity', 'lines.category', 'lines.project', 'payments.transaction'];

// Line descriptions and the invoice notes are encrypted at rest (see
// models/invoice.js); decorate() restores plaintext on the in-memory document,
// including the populated customer's own encrypted fields.
function decorate(doc) {
    if (!doc) return doc;
    doc.notes = decrypt({ iv: doc.notesIv, ciphertext: doc.notesCiphertext }, doc.owner) || '';
    (doc.lines || []).forEach((line) => {
        line.description = decrypt({ iv: line.descriptionIv, ciphertext: line.descriptionCiphertext }, doc.owner) || '';
    });
    if (doc.customer && doc.customer.emailIv !== undefined) decorateCustomer(doc.customer);
    return doc;
}
function decorateAll(docs) { docs.forEach(decorate); return docs; }

function encryptLines(lines, ownerId) {
    return (lines || []).map((l) => {
        const { iv, ciphertext } = encrypt(String(l.description || ''), ownerId);
        return {
            descriptionIv: iv,
            descriptionCiphertext: ciphertext,
            quantity: Number(l.quantity),
            unitPriceCents: Number(l.unitPriceCents),
            category: l.category || null,
            project: l.project || null
        };
    });
}

function prepareWrite({ notes, lines, ...rest }, ownerId = rest.owner) {
    const out = { ...rest };
    if (notes !== undefined) {
        const { iv, ciphertext } = encrypt(String(notes), ownerId);
        out.notesIv = iv;
        out.notesCiphertext = ciphertext;
    }
    if (lines !== undefined) out.lines = encryptLines(lines, ownerId);
    return out;
}

const list = async (ownerId, { entity, customer } = {}) => {
    const query = { owner: ownerId };
    if (entity) query.entity = entity;
    if (customer) query.customer = customer;
    return decorateAll(await Invoice.find(query).sort({ issueDate: -1, number: -1 }).populate(populateOpts).exec());
};
const findById = async (id, ownerId) => decorate(await Invoice.findOne({ _id: id, owner: ownerId }).populate(populateOpts).exec());
const create = async (data) => {
    const created = await Invoice.create(prepareWrite(data));
    return findById(created._id, data.owner);
};
// Every write bumps `rev`. With `ifRev` (the rev of the copy the caller checked its rules against) the write only
// happens if nobody wrote in between; null then means "not found or changed meanwhile", and the caller re-reads.
const guard = (id, ownerId, ifRev) => {
    const filter = { _id: id, owner: ownerId };
    if (ifRev !== undefined) filter.rev = ifRev ? ifRev : { $in: [0, null] };
    return filter;
};
const update = async (id, data, ownerId, { ifRev } = {}) => {
    const updated = await Invoice.findOneAndUpdate(guard(id, ownerId, ifRev), { $set: prepareWrite(data, ownerId), $inc: { rev: 1 } }, { returnDocument: 'after', runValidators: true }).exec();
    return updated ? findById(updated._id, ownerId) : null;
};
const remove = (id, ownerId) => Invoice.findOneAndDelete({ _id: id, owner: ownerId }).exec();

// $push / $pull so two payments recorded close together don't overwrite each
// other the way re-saving the whole array would; `ifRev` (see above) is what keeps the rules checked on the read
// (sent, within the balance) true at the moment of the write.
const addPayment = async (id, payment, ownerId, { ifRev } = {}) => {
    const updated = await Invoice.findOneAndUpdate(guard(id, ownerId, ifRev), { $push: { payments: payment }, $inc: { rev: 1 } }, { returnDocument: 'after' }).exec();
    return updated ? findById(updated._id, ownerId) : null;
};
const removePayment = async (id, paymentId, ownerId) => {
    const updated = await Invoice.findOneAndUpdate({ _id: id, owner: ownerId }, { $pull: { payments: { _id: paymentId } }, $inc: { rev: 1 } }, { returnDocument: 'after' }).exec();
    return updated ? findById(updated._id, ownerId) : null;
};

// Next free "INV-0001"-style number: one past the highest numeric suffix this
// owner already uses (so deleting or voiding never reuses a number).
const nextNumber = async (ownerId) => {
    const numbers = await Invoice.find({ owner: ownerId }).select('number').lean().exec();
    let max = 0;
    for (const { number } of numbers) {
        const match = /(\d+)\s*$/.exec(number);
        if (match) max = Math.max(max, Number(match[1]));
    }
    return `INV-${String(max + 1).padStart(4, '0')}`;
};

// Payments: a register transaction can fund several invoices, so the total
// already linked to it across all invoices is what's checked against its
// amount (see controllers/invoicesController.js).
const linkedCentsForTransaction = async (transactionId, ownerId, { excludeInvoiceId } = {}) => {
    const query = { owner: ownerId, 'payments.transaction': transactionId };
    if (excludeInvoiceId) query._id = { $ne: excludeInvoiceId };
    const invoices = await Invoice.find(query).select('payments').lean().exec();
    let sum = 0;
    for (const inv of invoices) {
        for (const p of inv.payments) if (String(p.transaction) === String(transactionId)) sum += p.amountCents;
    }
    return sum;
};

// Every transaction id that already backs a payment, for the match picker.
const linkedTransactionIds = async (ownerId) => {
    const invoices = await Invoice.find({ owner: ownerId, 'payments.transaction': { $ne: null } }).select('payments').lean().exec();
    const ids = new Set();
    for (const inv of invoices) for (const p of inv.payments) if (p.transaction) ids.add(String(p.transaction));
    return ids;
};

module.exports = { list, findById, create, update, remove, addPayment, removePayment, nextNumber, linkedCentsForTransaction, linkedTransactionIds, decorate };
