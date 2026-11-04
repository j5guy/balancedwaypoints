const mongoose = require('mongoose');
const Account = require('../../models/account');
const Transaction = require('../../models/transaction');

// The report is a ten-year window at most: the cost no longer grows with it much, but nothing needs more.
const MAX_MONTHS = 120;

// Net worth (all accounts, on- and off-budget) as of the end of each of the
// last `months` calendar months — a running balance, not a stored snapshot.
// Two queries however many months are asked for: the total of everything
// before the first month, then one grouped pass over the months themselves.
async function netWorth({ months = 12, ownerId } = {}) {
    const count = Math.min(Math.max(Math.trunc(Number(months)) || 12, 1), MAX_MONTHS);
    const accounts = await Account.find({ owner: ownerId }).exec();
    const startingTotal = accounts.reduce((sum, a) => sum + a.startingBalanceCents, 0);

    // .aggregate() bypasses Mongoose's usual query-side ObjectId casting —
    // req.authUserId round-trips through the session store's JSON
    // serialization as a plain string, so this needs an explicit cast.
    const ownerObjectId = new mongoose.Types.ObjectId(ownerId);
    const now = new Date();
    const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - count + 1, 1));
    const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));

    const [[before], inWindow] = await Promise.all([
        Transaction.aggregate([
            { $match: { owner: ownerObjectId, date: { $lt: first } } },
            { $group: { _id: null, total: { $sum: '$amountCents' } } }
        ]),
        Transaction.aggregate([
            { $match: { owner: ownerObjectId, date: { $gte: first, $lt: end } } },
            { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$date', timezone: 'UTC' } }, total: { $sum: '$amountCents' } } }
        ])
    ]);

    const byMonth = new Map(inWindow.map((row) => [row._id, row.total]));
    let running = startingTotal + (before ? before.total : 0);
    const points = [];
    for (let i = 0; i < count; i++) {
        const month = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + i, 1)).toISOString().slice(0, 7);
        running += byMonth.get(month) || 0;
        points.push({ month, netWorthCents: running });
    }
    return points;
}

module.exports = netWorth;
module.exports.MAX_MONTHS = MAX_MONTHS;
