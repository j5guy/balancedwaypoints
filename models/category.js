const mongoose = require('mongoose');

const categorySchema = new mongoose.Schema({
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    name: { type: String, required: true, trim: true, maxlength: [150, 'Name must be 150 characters or fewer'] },
    group: { type: mongoose.Schema.Types.ObjectId, ref: 'CategoryGroup', required: true },
    sortOrder: { type: Number, default: 0 },
    archived: { type: Boolean, default: false },
    // Business mode: free-text tax lines this category rolls up to on the
    // Business tax summary. Categories are shared across entities, so there is
    // one per entity kind: taxLine for kind 'business' (e.g. "Sch C line 8 -
    // Advertising"), taxLineRental for kind 'rental' (e.g. "Sch E line 9 -
    // Insurance"). Blank = none.
    taxLine: { type: String, trim: true, default: '' },
    taxLineRental: { type: String, trim: true, default: '' }
}, { timestamps: true });

categorySchema.index({ owner: 1, group: 1, name: 1 }, { unique: true });

module.exports = mongoose.model('Category', categorySchema);
