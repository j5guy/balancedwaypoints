const { click, pause, hover, seedDemoBudget, cleanupDemoBudget } = require('../lib/record');

// The Dashboard: the month's widgets, the range picker, and the Customize panel (opened, then closed
// without changing anything). Creates sample data first (unrecorded) and removes it afterwards.
module.exports = {
    name: '11-dashboard-tour',
    setup: (page) => seedDemoBudget(page),
    async record(page) {
        await page.goto('/dashboard');
        await pause(page, 2500);

        await hover(page, '#dashboard-widgets', { after: 3500 });
        await hover(page, '#dashboard-range-preset', { after: 1500 });
        await click(page, '#dashboard-prev-month-btn', { after: 2500 });
        await click(page, '#dashboard-next-month-btn', { after: 2000 });

        await click(page, '#customize-dashboard-btn', { after: 2500 });
        await hover(page, '#singleton-widget-checklist', { after: 2500 });
        await hover(page, '#add-widget-type', { after: 2000 });
        await click(page, '#cancel-widgets-btn', { after: 1800 });
    },
    cleanup: (page) => cleanupDemoBudget(page),
};
