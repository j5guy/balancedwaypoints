const mongoose = require('mongoose');

// Business mode (see services/licensing/addons.js): something spend or income
// is attributed to — a product, a client, a service. A transaction (or one of
// its split lines) points at one, which is what lets a single Render bill be
// broken out per service in the Business reports.
const projectSchema = new mongoose.Schema({
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    name: { type: String, required: true, trim: true, maxlength: [150, 'Name must be 150 characters or fewer'] },
    // Hidden from the pickers but kept on existing transactions, like
    // Category.archived.
    archived: { type: Boolean, default: false }
}, { timestamps: true });

projectSchema.index({ owner: 1, name: 1 }, { unique: true });

module.exports = mongoose.model('Project', projectSchema);
