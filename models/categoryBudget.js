const mongoose = require('mongoose');
const { centsField } = require('../utils/validate');
const { MONTH_RE } = require('../utils/month');

// One row per (category, month) — the amount assigned to that envelope that
// month. Category balances/rollover are computed on read from this plus
// Transaction totals (services/budget/envelope.js), never stored.
const categoryBudgetSchema = new mongoose.Schema({
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    category: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', required: true },
    // 'YYYY-MM', a real month (see utils/month.js)
    month: { type: String, required: true, match: [MONTH_RE, 'Month must be a real month in YYYY-MM format'] },
    assignedCents: centsField({ default: 0 })
}, { timestamps: true });

categoryBudgetSchema.index({ owner: 1, category: 1, month: 1 }, { unique: true });

module.exports = mongoose.model('CategoryBudget', categoryBudgetSchema);
