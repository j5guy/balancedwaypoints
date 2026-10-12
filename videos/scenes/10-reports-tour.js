const { click, pause, hover, scrollTo, seedDemoBudget, cleanupDemoBudget } = require('../lib/record');

// Reports: spending by category, income vs. expense, and net worth, then step through the months.
// Creates a few accounts' worth of sample transactions first (unrecorded) and removes them afterwards.
module.exports = {
    name: '10-reports-tour',
    setup: (page) => seedDemoBudget(page),
    async record(page) {
        await page.goto('/reports');
        await pause(page, 2500);

        await hover(page, '#spending-chart', { after: 3000 });
        await scrollTo(page, '#income-expense-chart', { after: 3000 });
        await scrollTo(page, '#net-worth-tbody', { after: 3000 });
        await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
        await pause(page, 1500);

        await click(page, '#prev-month-btn', { after: 2500 });
        await click(page, '#next-month-btn', { after: 2500 });
    },
    cleanup: (page) => cleanupDemoBudget(page),
};
