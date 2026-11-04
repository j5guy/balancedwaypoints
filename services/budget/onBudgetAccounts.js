const mongoose = require('mongoose');
const Account = require('../../models/account');

// The ids of the owner's on-budget accounts. Only money that moves through these is budgeted: an envelope balance
// must come out of an on-budget account, so category activity anywhere else (a loan, a home, an investment account)
// stays out of the budget page, Ready to Assign and the spending report, the same as it already does for Income vs
// Expense. The ids are cast here because callers use them in .aggregate(), which doesn't cast.
async function onBudgetAccountIds(ownerId) {
    const rows = await Account.find({ owner: new mongoose.Types.ObjectId(ownerId), onBudget: true }).select('_id').lean();
    return rows.map((row) => row._id);
}

module.exports = { onBudgetAccountIds };
