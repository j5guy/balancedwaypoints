const { click, type, pause, hover, scrollTo, gotoAdmin } = require('../lib/record');

// Admin → Settings: the address used in links inside emails, the default timezone and logging. Points at the
// controls and types a sample address, but never saves. Needs an admin account.
module.exports = {
    name: '15-admin-settings',
    async record(page) {
        await gotoAdmin(page);
        await pause(page, 1800);
        await click(page, 'a[href="/admin/settings"]', { after: 2500 });

        await scrollTo(page, '#app-base-url', { after: 2500 });
        await type(page, '#app-base-url', 'https://budget.example.com', { delay: 60, after: 2000 });
        await hover(page, '#save-app-url-btn', { after: 1800 });
        await page.locator('#app-base-url').fill('');

        await scrollTo(page, '#default-timezone', { after: 2500 });
        await hover(page, '#save-timezone-btn', { after: 1500 });

        await scrollTo(page, '#logging-destination', { after: 2500 });
    },
};
