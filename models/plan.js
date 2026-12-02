const mongoose = require('mongoose');

// One tab of the Plan page: a named worksheet (models/planItem.js holds its lines). A person can keep several, such as
// "Current" and "If I cancel streaming", duplicate one to try a change, and compare them side by side.
const planSchema = new mongoose.Schema({
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    name: { type: String, required: true, trim: true, maxlength: [150, 'Name must be 150 characters or fewer'] },
    // Tab order.
    sortOrder: { type: Number, default: () => Date.now() }
}, { timestamps: true });

planSchema.index({ owner: 1, sortOrder: 1 });
planSchema.index({ owner: 1, name: 1 }, { unique: true });

module.exports = mongoose.model('Plan', planSchema);
