const mongoose = require('mongoose');

// Business mode (see services/licensing/addons.js): someone you invoice.
// The name stays readable so lists sort and the unique index works; the contact
// details and notes are encrypted at rest like a payee's (AES-256-GCM, see
// utils/secretCrypto.js and services/database/customers.js).
const customerSchema = new mongoose.Schema({
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    name: { type: String, required: true, trim: true, maxlength: [150, 'Name must be 150 characters or fewer'] },
    emailIv: { type: String, default: null },
    emailCiphertext: { type: String, default: null },
    addressIv: { type: String, default: null },
    addressCiphertext: { type: String, default: null },
    phoneIv: { type: String, default: null },
    phoneCiphertext: { type: String, default: null },
    notesIv: { type: String, default: null },
    notesCiphertext: { type: String, default: null },
    archived: { type: Boolean, default: false }
}, { timestamps: true });

customerSchema.index({ owner: 1, name: 1 }, { unique: true });

module.exports = mongoose.model('Customer', customerSchema);
