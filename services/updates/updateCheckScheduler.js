// Update checks are admin-configurable (Admin > Updates), unlike the other
// fixed jobs in services/schedules/scheduler.js — so, same as
// services/backup/backupScheduler.js, the underlying cron task has to be
// torn down and rebuilt whenever the interval setting changes.
const cron = require('node-cron');
const settingsDb = require('../database/settings');
const { checkForUpdates } = require('./checkForUpdates');
const logger = require('../../utils/logger');

let task = null;

async function reload() {
    if (task) {
        task.stop();
        task = null;
    }

    const { intervalHours } = await settingsDb.getUpdateCheckSettings();
    task = cron.schedule(`0 */${intervalHours} * * *`, () => {
        checkForUpdates().catch((err) => logger.error('Scheduled update check failed: ' + err.message));
    });
    logger.info(`Scheduled update check armed: every ${intervalHours}h.`);

    // Fire one off immediately too (not awaited), so the footer/admin page
    // has real data shortly after a restart or a schedule change instead of
    // waiting for the next cron tick.
    checkForUpdates().catch((err) => logger.error('Startup update check failed: ' + err.message));
}

module.exports = { reload };
