const { click, type, pause, hover, pick, isoDate, createAccount, cleanupByName } = require('../lib/record');

const ACCOUNT = 'Demo Checking';
const SCHEDULE = 'Rent';

// Schedules: a repeating bill, with the next date and how often it repeats. Creates an account first
// (unrecorded), and removes the schedule and account afterwards.
module.exports = {
    name: '08-schedules',
    async setup(page) {
        await createAccount(page, { name: ACCOUNT, balance: 3000 });
    },
    async record(page) {
        await page.goto('/schedules');
        await pause(page, 1800);

        await click(page, '#new-schedule-btn', { after: 1200 });
        await type(page, '#sched-name', SCHEDULE);
        await pick(page, '#sched-account', ACCOUNT);
        await type(page, '#sched-amount', '-1200');
        await type(page, '#sched-payee', 'Landlord');

        await page.locator('#sched-next-date').fill(isoDate(10));
        await hover(page, '#sched-next-date', { after: 1500 });

        await pick(page, '#sched-freq-kind', 'fixed interval');
        await hover(page, '#sched-interval-group', { after: 1800 });
        await hover(page, '#sched-reminder', { after: 1500 });

        await click(page, '#save-schedule-btn', { after: 2500 });
        await hover(page, 'table tbody tr', { after: 2500 });
    },
    cleanup: (page) => cleanupByName(page, { schedules: [SCHEDULE], accounts: [ACCOUNT], payees: ['Landlord'] }),
};
