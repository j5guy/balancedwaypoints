const mongoose = require('mongoose');
const { centsField } = require('../utils/validate');
const { SECTIONS, FREQUENCIES } = require('../public/js/planMath');

const SOURCE_TYPES = ['manual', 'schedule', 'register'];

// One line of the Plan page (the live "does my income cover my transfers and expenses" worksheet): a name, an amount and
// how often it repeats. A plan line is its own number, not a view of a schedule or of the register: it starts as one when
// it is added from a suggestion and is then the person's to change, so trying a different amount never touches a real
// schedule or transaction.
const planItemSchema = new mongoose.Schema({
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    // The tab (models/plan.js) the line is on. Lines saved before there were tabs have none until the first request
    // after the upgrade moves them onto the owner's first plan (services/database/plans.js, ensureDefault).
    plan: { type: mongoose.Schema.Types.ObjectId, ref: 'Plan', default: null },
    section: { type: String, enum: SECTIONS, required: true },
    name: { type: String, required: true, trim: true, maxlength: [150, 'Name must be 150 characters or fewer'] },
    // Always a positive amount: the section says whether it comes in or goes out.
    amountCents: centsField({ required: true, min: [0, 'Amount can not be negative'] }),
    frequency: { type: String, enum: FREQUENCIES, default: 'monthly' },
    // The what-if switch: false keeps the line in the list but out of every total.
    included: { type: Boolean, default: true },
    // Where the line came from, so the page can offer to refresh it when its schedule changes and does not suggest the
    // same thing twice. 'schedule' lines carry sourceKey `schedule:<id>`, 'register' lines `reg:...` (see
    // services/plan/suggestions.js); manual lines carry none.
    sourceType: { type: String, enum: SOURCE_TYPES, default: 'manual' },
    sourceKey: { type: String, default: null, maxlength: 200 },
    // A suggestion the person turned down. Kept (rather than deleted) only so it is not suggested again; it is never
    // shown in the plan and never counted.
    dismissed: { type: Boolean, default: false },
    sortOrder: { type: Number, default: () => Date.now() }
}, { timestamps: true });

planItemSchema.index({ owner: 1, plan: 1, sortOrder: 1 });
// A suggestion can be added to a plan only once (the same suggestion may be on several plans).
planItemSchema.index({ owner: 1, plan: 1, sourceKey: 1 }, { unique: true, partialFilterExpression: { sourceKey: { $type: 'string' } } });

module.exports = mongoose.model('PlanItem', planItemSchema);
module.exports.SOURCE_TYPES = SOURCE_TYPES;
