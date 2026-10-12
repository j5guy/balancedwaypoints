const { click, type, pause, hover, pick, cleanupByName } = require('../lib/record');

const NAME = 'Demo Checking';

// Accounts → Add account: name it, choose a type, give it a starting balance. Deletes the account afterwards.
module.exports = {
    name: '01-add-account',
    async record(page) {
        await page.goto('/accounts');
        await pause(page, 1800);

        await click(page, '#new-account-btn', { after: 1200 });
        await type(page, '#acct-name', NAME);
        await pick(page, '#acct-type', 'Checking');
        await type(page, '#acct-balance', '2500');
        await hover(page, '#acct-on-budget', { after: 1800 });
        await click(page, '#save-account-btn', { after: 2500 });

        // The new account appears in the list, with its balance.
        const row = page.locator('#accounts-tbody tr', { hasText: NAME });
        await hover(page, row, { after: 2500 });
    },
    cleanup: (page) => cleanupByName(page, { accounts: [NAME] }),
};
