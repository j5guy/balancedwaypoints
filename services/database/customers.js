const Customer = require('../../models/customer');
const Invoice = require('../../models/invoice');
const { encrypt, decrypt } = require('../../utils/secretCrypto');

const ENCRYPTED_FIELDS = ['email', 'address', 'phone', 'notes'];

// Contact details and notes are encrypted at rest (see models/customer.js);
// decorate() puts the plaintext back on the in-memory document.
function decorate(doc) {
    if (!doc) return doc;
    for (const field of ENCRYPTED_FIELDS) {
        doc[field] = decrypt({ iv: doc[`${field}Iv`], ciphertext: doc[`${field}Ciphertext`] }, doc.owner) || '';
    }
    return doc;
}
function decorateAll(docs) { docs.forEach(decorate); return docs; }

// create sends every field, update only the ones actually submitted.
function prepareWrite(data, ownerId = data.owner) {
    const out = { ...data };
    for (const field of ENCRYPTED_FIELDS) {
        if (data[field] === undefined) continue;
        const { iv, ciphertext } = encrypt(String(data[field]), ownerId);
        delete out[field];
        out[`${field}Iv`] = iv;
        out[`${field}Ciphertext`] = ciphertext;
    }
    return out;
}

const list = async (ownerId) => decorateAll(await Customer.find({ owner: ownerId }).sort({ name: 1 }).exec());
const findById = async (id, ownerId) => decorate(await Customer.findOne({ _id: id, owner: ownerId }).exec());
const create = async (data) => decorate(await Customer.create(prepareWrite(data)));
const update = async (id, data, ownerId) => decorate(await Customer.findOneAndUpdate({ _id: id, owner: ownerId }, prepareWrite(data, ownerId), { returnDocument: 'after', runValidators: true }).exec());

// A customer with invoices can't be deleted (it would orphan them) — archive
// it instead. Returns 'in-use' in that case.
const remove = async (id, ownerId) => {
    if (await Invoice.exists({ owner: ownerId, customer: id })) return 'in-use';
    return Customer.findOneAndDelete({ _id: id, owner: ownerId }).exec();
};

module.exports = { list, findById, create, update, remove, decorate };
