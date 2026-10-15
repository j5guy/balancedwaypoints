const mongoose = require('mongoose');

const ENTITY_KINDS = ['business', 'rental'];

// Business mode (see services/licensing/addons.js): a separate set of books —
// a company, a rental property. Accounts are assigned to at most one entity
// (models/account.js's `entity`), and every Business report is run for one
// entity at a time. `kind` picks which tax-line column (Category.taxLine vs
// Category.taxLineRental) its tax summary uses.
const entitySchema = new mongoose.Schema({
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    name: { type: String, required: true, trim: true, maxlength: [150, 'Name must be 150 characters or fewer'] },
    kind: { type: String, enum: ENTITY_KINDS, default: 'business' },
    archived: { type: Boolean, default: false }
}, { timestamps: true });

entitySchema.index({ owner: 1, name: 1 }, { unique: true });

module.exports = mongoose.model('Entity', entitySchema);
module.exports.ENTITY_KINDS = ENTITY_KINDS;
