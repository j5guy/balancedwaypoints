const { click, pause, openMenu } = require('../lib/record');

// The light/dark toggle in the menu, staying dark as you move between pages. Read-only (the choice is only
// remembered in the recording's own browser). Ends on light.
module.exports = {
    name: '12-dark-mode',
    async record(page) {
        await page.goto('/dashboard');
        await pause(page, 1800);

        await openMenu(page);
        await click(page, '#theme-toggle', { after: 2500 });

        for (const path of ['/budget', '/accounts', '/reports']) {
            await page.goto(path);
            await pause(page, 2500);
        }

        await openMenu(page);
        await click(page, '#theme-toggle', { after: 2000 });
    },
};
