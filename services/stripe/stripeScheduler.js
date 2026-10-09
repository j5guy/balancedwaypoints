// Background Stripe sync, every 4 hours (offset from the bank sync so the two
// don't start together). A payout waits for its bank deposit, so running the
// bank sync first and this one after is what lets a payout pair up quickly.
// Skipped entirely unless the install is licensed for Business mode.
const cron = require('node-cron');
const connectionsDb = require('../database/stripeConnections');
const { syncConnection } = require('./syncService');
const { hasAddon, ADDON_BUSINESS } = require('../licensing/addons');
const logger = require('../../utils/logger');

async function runAllSyncs() {
    if (!(await hasAddon(ADDON_BUSINESS))) return;
    const connections = await connectionsDb.listAll();
    for (const connection of connections) {
        try {
            const result = await syncConnection(connection);
            if (result.created > 0 || result.linkedPayouts > 0) {
                logger.info(`Stripe sync: imported ${result.created} entr${result.created === 1 ? 'y' : 'ies'}, paired ${result.linkedPayouts} payout(s) for connection ${connection._id}.`);
            }
        } catch (err) {
            logger.error(`Stripe sync failed for connection ${connection._id}: ${err.message}`);
        }
    }
}

function startStripeScheduler() {
    cron.schedule('30 */4 * * *', () => {
        runAllSyncs().catch((err) => logger.error('Stripe scheduled sync run failed: ' + err.message));
    });
    runAllSyncs().catch((err) => logger.error('Initial Stripe sync run failed: ' + err.message));
}

module.exports = startStripeScheduler;
module.exports.runAllSyncs = runAllSyncs;
