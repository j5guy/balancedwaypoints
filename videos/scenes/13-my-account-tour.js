const { click, pause, hover, scrollTo, openMenu } = require('../lib/record');

// My Account: the settings pages: General, Email notifications (including the optional weekly summary),
// and Backups. Opens each and points at the main controls without changing or running anything.
module.exports = {
    name: '13-my-account-tour',
    async record(page) {
        await page.goto('/dashboard');
        await pause(page, 1500);
        await openMenu(page);
        await click(page, '#nav-menu a[href="/account"]', { after: 2500 });

        await hover(page, 'a[href="/account/general"]', { after: 1200 });
        await hover(page, 'a[href="/account/notifications"]', { after: 1200 });
        await hover(page, 'a[href="/account/appearance"]', { after: 1200 });
        await hover(page, 'a[href="/account/backups"]', { after: 1200 });

        // General
        await click(page, 'a[href="/account/general"]', { after: 2000 });
        await hover(page, '#home-dashboard', { after: 1800 });
        await hover(page, '#timezone', { after: 1800 });
        await page.goBack();
        await pause(page, 1200);

        // Email notifications
        await click(page, 'a[href="/account/notifications"]', { after: 2000 });
        await hover(page, '#notify-email', { after: 1800 });
        await hover(page, '#app-base-url', { after: 2200 });
        await hover(page, '#weekly-report-email', { after: 1800 });
        await hover(page, '#test-weekly-btn', { after: 2500 });
        await page.goBack();
        await pause(page, 1200);

        // Backups
        await click(page, 'a[href="/account/backups"]', { after: 2000 });
        await hover(page, '#backup-frequency', { after: 1800 });
        await hover(page, '#backup-retention', { after: 1800 });
        await scrollTo(page, '#run-backup-btn', { after: 2500 });
    },
};
