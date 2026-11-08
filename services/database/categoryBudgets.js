const CategoryBudget = require('../../models/categoryBudget');
const { InputError } = require('../../utils/validate');
const { checkMonth } = require('../../utils/month');

const forMonth = (month, ownerId) => CategoryBudget.find({ owner: ownerId, month }).exec();

// All rows up to and including a given month, per category — used to
// compute rolling balances (services/budget/envelope.js) without needing to
// re-scan every month from the beginning each time a later one is requested.
const upToMonth = (month, ownerId) => CategoryBudget.find({ owner: ownerId, month: { $lte: month } }).exec();

// An upsert's validators don't cover the field that comes from the filter, so the month is checked here too: a row
// for a month that doesn't exist can't be shown or removed from any month page.
const requireMonth = (month) => {
    const problem = checkMonth('month', month);
    if (problem) throw new InputError(problem);
};

const assign = async (categoryId, month, assignedCents, ownerId) => {
    requireMonth(month);
    return CategoryBudget.findOneAndUpdate(
        { owner: ownerId, category: categoryId, month },
        { assignedCents },
        { upsert: true, returnDocument: 'after', runValidators: true }
    ).exec();
};

// Copies every category's assignedCents from fromMonth into toMonth —
// upserts per category, so a category with no row yet in toMonth gets one
// created, and one that already has an assignment there gets overwritten.
// Categories with nothing assigned in fromMonth are left untouched in
// toMonth (there's nothing to copy for them).
const copyMonth = async (fromMonth, toMonth, ownerId) => {
    requireMonth(fromMonth);
    requireMonth(toMonth);
    const rows = await forMonth(fromMonth, ownerId);
    // One round trip for every category instead of one upsert each.
    if (rows.length) {
        await CategoryBudget.bulkWrite(rows.map((r) => ({
            updateOne: {
                filter: { owner: ownerId, category: r.category, month: toMonth },
                update: { $set: { assignedCents: r.assignedCents } },
                upsert: true
            }
        })));
    }
    return rows.length;
};

module.exports = { forMonth, upToMonth, assign, copyMonth };
