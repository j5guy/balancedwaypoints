// One-time cleanup for bank-synced transactions that carry the bank's time of day. Before version 1.9.4 the bank sync
// stored each transaction's real timestamp, while everything else in the app (hand-entered rows, imports, budget months,
// the register's date) works with calendar days at UTC midnight. A purchase at 9 pm New York time on October 31 was
// stored as November 1, 01:00 UTC, so it showed on the wrong day and counted in the next month's budget and reports.
//
// This gives each such row the calendar day it fell on in its owner's time zone (the person's own setting, else the
// admin default), stored at UTC midnight, like a hand-entered row. Only rows imported by the bank sync (importedId
// starting "simplefin:") whose date is not already midnight are touched, and only the date changes.
//
// Dry run by default: it counts the rows per person and how many would move to a different day. Pass --apply to
// change them. Back up first (Admin > Backups). Budget and report numbers for the affected months will change to
// match the register.
//
// Usage:
//   node scripts/normalizeSyncedDates.js
//   node scripts/normalizeSyncedDates.js --apply
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const mongoose = require('mongoose');
const buildMongoUri = require('../config/mongoUri');
const Transaction = require('../models/transaction');
const User = require('../models/user');
const timezoneSettings = require('../services/settings/timezone');
const { todayInZone } = require('../utils/timezone');

const apply = process.argv.includes('--apply');

const isMidnightUtc = (date) => date.getTime() % 86400000 === 0;

async function run() {
    await mongoose.connect(buildMongoUri());
    await timezoneSettings.reload();

    const users = await User.find({}).select('preferences.timezone').lean();
    const zoneOf = new Map(users.map((u) => [String(u._id), timezoneSettings.resolveTimezone(u.preferences && u.preferences.timezone)]));

    // Raw collection: no schema defaults or validators in the way of a date-only change.
    const cursor = Transaction.collection.find({ importedId: { $regex: '^simplefin:' } }, { projection: { owner: 1, date: 1 } });
    const perOwner = new Map();
    const updates = [];
    for await (const row of cursor) {
        const date = new Date(row.date);
        if (Number.isNaN(date.getTime()) || isMidnightUtc(date)) continue;
        const zone = zoneOf.get(String(row.owner)) || timezoneSettings.getDefaultTimezone();
        const fixed = todayInZone(zone, date);
        const stats = perOwner.get(String(row.owner)) || { rows: 0, movedDay: 0, zone };
        stats.rows++;
        if (fixed.toISOString().slice(0, 10) !== date.toISOString().slice(0, 10)) stats.movedDay++;
        perOwner.set(String(row.owner), stats);
        updates.push({ updateOne: { filter: { _id: row._id }, update: { $set: { date: fixed } } } });
    }

    if (!updates.length) {
        console.log('No bank-synced transactions carry a time of day, nothing to do.');
        await mongoose.disconnect();
        return;
    }

    for (const [owner, s] of perOwner) {
        console.log(`${owner}: ${s.rows} row(s) with a time of day (${s.zone}), ${s.movedDay} of them move to a different day`);
    }
    console.log(`Total: ${updates.length} row(s).`);

    if (!apply) {
        console.log('Dry run: nothing was changed. Run again with --apply to update them.');
    } else {
        for (let i = 0; i < updates.length; i += 1000) await Transaction.collection.bulkWrite(updates.slice(i, i + 1000));
        console.log(`Updated ${updates.length} row(s).`);
    }
    await mongoose.disconnect();
}

run().catch(async (err) => {
    console.error(err.message);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
});
