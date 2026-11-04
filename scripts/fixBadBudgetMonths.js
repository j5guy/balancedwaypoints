// One-time cleanup for budget rows saved under a month that doesn't exist (2026-13, 2026-00, 9999-99). Before
// version 1.6.3 the API only checked "four digits, dash, two digits", so a typo in a URL or a script could write one.
// A month page never shows such a row, but it still counts as assigned money in the months after it, so Ready to
// Assign is lower than it should be and the amount can't be removed from the screen.
//
// Dry run by default: it lists every row with a month that isn't YYYY-MM (a real month, 2000 to 2100) and the
// amount each person has stuck in them. Pass --apply to delete those rows. Deleting a row gives that amount back
// to Ready to Assign.
//
// Usage:
//   node scripts/fixBadBudgetMonths.js
//   node scripts/fixBadBudgetMonths.js --apply
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const mongoose = require('mongoose');
const buildMongoUri = require('../config/mongoUri');
const CategoryBudget = require('../models/categoryBudget');
const { MONTH_RE } = require('../utils/month');

const apply = process.argv.includes('--apply');

async function run() {
    await mongoose.connect(buildMongoUri());

    // Raw collection: the model's own month check would hide the rows this is looking for.
    const rows = await CategoryBudget.collection.find({ month: { $not: MONTH_RE } }).toArray();
    if (!rows.length) {
        console.log('No budget rows with an invalid month were found, nothing to do.');
        await mongoose.disconnect();
        return;
    }

    const byOwner = new Map();
    for (const row of rows) {
        console.log(`${apply ? 'DELETE' : 'FOUND '} ${row._id} owner ${row.owner} category ${row.category} month ${JSON.stringify(row.month)} assigned ${row.assignedCents}`);
        byOwner.set(String(row.owner), (byOwner.get(String(row.owner)) || 0) + (Number(row.assignedCents) || 0));
    }
    for (const [owner, cents] of byOwner) console.log(`Owner ${owner}: ${(cents / 100).toFixed(2)} assigned in invalid months`);

    if (apply) {
        const result = await CategoryBudget.collection.deleteMany({ _id: { $in: rows.map((r) => r._id) } });
        console.log(`Deleted ${result.deletedCount} row(s).`);
    } else {
        console.log(`${rows.length} row(s) found. Run again with --apply to delete them.`);
    }
    await mongoose.disconnect();
}

run().catch(async (err) => {
    console.error(err);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
});
