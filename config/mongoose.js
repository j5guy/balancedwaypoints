require('dotenv').config();
const mongoose = require('mongoose');
const buildMongoUri = require('./mongoUri');
const { checkScheduledTransactionIndex } = require('../services/health/scheduledIndexCheck');
const { checkSimplefinLinkIndex } = require('../services/health/simplefinLinkIndexCheck');
const { HEX_COLOR_RE, DEFAULT_FORECAST_COLOR } = require('../utils/hexColor');

// Run the schema validators (name lengths, whole-number cents, enums) on update queries too, not only on save(): most
// of this app writes through findOneAndUpdate, which skips them by default.
mongoose.set('runValidators', true);

// One-time repair for accounts that saved preferences.dashboard.widgets
// back when it was a plain array of type strings (e.g. "summary"), before
// it became an array of {id, type, accountId} instances (see
// models/user.js). Those stale string entries load fine (Mongoose hydration
// is lenient), but ANY save() on the document — including just the
// lastLoginAt touch every login does, local or LDAP — re-validates the
// whole document and fails, blocking login entirely for that account.
//
// Goes through mongoose.connection.collection('users') — the raw MongoDB
// driver, bypassing Mongoose's schema casting/validation — rather than
// loading each User through the model and re-saving it: a Mongoose-level
// fix (e.g. a pre-validate hook) would depend on exactly how Mongoose's
// cast-then-defer-to-validate internals represent an already-invalid path
// in memory, which isn't a stable enough assumption to build a real fix on.
// A raw update just rewrites the stored BSON directly, so it's correct
// regardless of that. $type: 'string' against an array field matches any
// document where at least one element of that array is a string — the
// signature of the old format.
async function repairLegacyDashboardWidgets() {
    const users = mongoose.connection.collection('users');
    const affected = await users.find(
        { 'preferences.dashboard.widgets': { $type: 'string' } },
        { projection: { 'preferences.dashboard.widgets': 1 } }
    ).toArray();

    for (const user of affected) {
        const widgets = (user.preferences.dashboard.widgets || []).map((w) => (
            typeof w === 'string' ? { id: w, type: w, accountId: null } : w
        ));
        await users.updateOne({ _id: user._id }, { $set: { 'preferences.dashboard.widgets': widgets } });
    }

    if (affected.length > 0) {
        console.log(`✅ Repaired legacy preferences.dashboard.widgets on ${affected.length} account(s)`);
    }
}

// An account's forecast warning color is drawn into the register's chart, so it must be a plain '#rrggbb'. Before 1.9.24
// any string was stored; anything else (from an old request, a script or a restored file) goes back to the default.
// Raw collection: the schema's own check would hide the rows this is looking for.
async function repairForecastThresholdColors() {
    const result = await mongoose.connection.collection('accounts').updateMany(
        { forecastThresholdColor: { $exists: true, $not: HEX_COLOR_RE } },
        { $set: { forecastThresholdColor: DEFAULT_FORECAST_COLOR } }
    );
    if (result.modifiedCount > 0) {
        console.log(`✅ Reset the forecast warning color on ${result.modifiedCount} account(s) that held something other than a #rrggbb color`);
    }
    return result.modifiedCount;
}

// One-time-per-start cleanup: shares whose account was deleted before deleting an account removed its shares. They no
// longer grant access (services/database/accountShares.js only counts shares with a live account), but they would sit
// in the database forever with nothing on screen to remove them. Raw collections: no schema in the way.
async function repairOrphanedAccountShares() {
    const shares = mongoose.connection.collection('accountshares');
    const accountIds = await shares.distinct('account');
    if (!accountIds.length) return;
    const live = new Set((await mongoose.connection.collection('accounts').find({ _id: { $in: accountIds } }, { projection: { _id: 1 } }).toArray()).map((a) => String(a._id)));
    const gone = accountIds.filter((id) => !live.has(String(id)));
    if (!gone.length) return;
    const result = await shares.deleteMany({ account: { $in: gone } });
    console.log(`✅ Removed ${result.deletedCount} account share(s) whose account no longer exists`);
}

const mongooseConnect = async () => {
    try {
        await mongoose.connect(buildMongoUri());
        console.log('✅ MongoDB Connected Using Mongoose');
    } catch (err) {
        console.error(`❌ Error: ${err.message}`);
        process.exit(1);
    }

    // Best-effort — a problem here shouldn't take the whole app down, since
    // a failed repair just leaves the affected account(s) in the same
    // already-broken state they were in before this ran, not a new one.
    try {
        await repairLegacyDashboardWidgets();
    } catch (err) {
        console.error(`⚠️  Legacy dashboard widgets repair failed: ${err.message}`);
    }

    try {
        await repairOrphanedAccountShares();
    } catch (err) {
        console.error(`⚠️  Orphaned account share cleanup failed: ${err.message}`);
    }

    try {
        await repairForecastThresholdColors();
    } catch (err) {
        console.error(`⚠️  Forecast warning color repair failed: ${err.message}`);
    }

    // Builds the unique index that stops a schedule occurrence being posted twice. If the database already holds
    // duplicates it can't be built; the app still starts, and admins are shown what to run (a banner, plus the log).
    await checkScheduledTransactionIndex();
    // Same idea for the unique index that stops one bank account being linked to two local accounts.
    await checkSimplefinLinkIndex();
};

module.exports = mongooseConnect;
module.exports.repairOrphanedAccountShares = repairOrphanedAccountShares;
module.exports.repairForecastThresholdColors = repairForecastThresholdColors;
