// One-time cleanup for schedule occurrences that the auto-enter cron posted
// more than once (two overlapping runs each posting the same occurrence).
// Duplicates are rows with the same schedule + scheduleOccurrenceDate +
// account. Per group it keeps one row (a reconciled one if any, else the
// oldest) and deletes the rest; for a transfer/autopay row the whole linked
// pair (shared transferId) goes, so no orphan leg is left on the other account.
//
// Dry run by default — prints what it WOULD delete. Pass --apply to delete.
// Run it before the unique index in models/transaction.js can build, then
// restart the app.
//
// Usage:
//   node scripts/dedupeScheduledTransactions.js
//   node scripts/dedupeScheduledTransactions.js --apply
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const mongoose = require('mongoose');
const buildMongoUri = require('../config/mongoUri');
const Transaction = require('../models/transaction');

const apply = process.argv.includes('--apply');

async function run() {
    await mongoose.connect(buildMongoUri());

    const groups = await Transaction.aggregate([
        { $match: { schedule: { $type: 'objectId' }, scheduleOccurrenceDate: { $type: 'date' } } },
        { $group: {
            _id: { schedule: '$schedule', occ: '$scheduleOccurrenceDate', account: '$account' },
            ids: { $push: '$_id' },
            count: { $sum: 1 }
        } },
        { $match: { count: { $gt: 1 } } }
    ]);

    if (!groups.length) {
        console.log('No duplicate scheduled transactions found — nothing to do.');
        await mongoose.disconnect();
        return;
    }

    const keepIds = new Set();
    const extras = [];
    for (const g of groups) {
        const rows = await Transaction.find({ _id: { $in: g.ids } }).select('_id cleared transferId date amountCents').lean();
        rows.sort((a, b) => {
            const ra = a.cleared === 'reconciled' ? 0 : 1;
            const rb = b.cleared === 'reconciled' ? 0 : 1;
            return ra - rb || String(a._id).localeCompare(String(b._id));
        });
        keepIds.add(String(rows[0]._id));
        extras.push(...rows.slice(1));
    }

    const toDelete = new Map(); // transaction id -> row
    const transferIds = new Set();
    for (const row of extras) {
        if (row.cleared === 'reconciled') {
            console.log(`SKIP ${row._id}: duplicate but reconciled — delete by hand if wanted`);
            continue;
        }
        if (row.transferId) transferIds.add(String(row.transferId));
        else toDelete.set(String(row._id), row);
    }

    // Take both legs of every duplicate pair, but never a row we decided to keep.
    for (const tid of transferIds) {
        const legs = await Transaction.find({ transferId: tid }).select('_id cleared date amountCents').lean();
        if (legs.some(l => keepIds.has(String(l._id)) || l.cleared === 'reconciled')) {
            console.log(`SKIP transfer ${tid}: a leg is the kept or a reconciled row — review by hand`);
            continue;
        }
        legs.forEach(l => toDelete.set(String(l._id), l));
    }

    console.log(`${groups.length} duplicated occurrence(s); ${toDelete.size} row(s) ${apply ? 'deleting' : 'would be deleted'}:`);
    for (const row of toDelete.values()) {
        console.log(`  ${row._id}  ${new Date(row.date).toISOString().slice(0, 10)}  ${row.amountCents}`);
    }

    if (apply && toDelete.size) {
        const res = await Transaction.deleteMany({ _id: { $in: [...toDelete.keys()] } });
        console.log(`Deleted ${res.deletedCount} row(s). Restart the app so the unique index builds.`);
    } else if (!apply) {
        console.log('Dry run — re-run with --apply to delete.');
    }
    await mongoose.disconnect();
}

run().catch((err) => {
    console.error(err.message);
    process.exit(1);
});
