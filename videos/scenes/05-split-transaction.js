const { click, type, pause, hover, pick, createAccount, createCategories, cleanupByName } = require('../lib/record');

const ACCOUNT = 'Demo Checking';
const GROUP = 'Everyday';

// One purchase split across two categories, from the register's full form. Creates an account and two
// categories first (unrecorded), and removes everything afterwards.
module.exports = {
    name: '05-split-transaction',
    async setup(page, state) {
        state.account = await createAccount(page, { name: ACCOUNT, balance: 1500 });
        await createCategories(page, GROUP, ['Groceries', 'Household']);
    },
    async record(page, state) {
        await page.goto(`/accounts/${state.account}`);
        await pause(page, 2000);

        await click(page, '#qa-full-form-btn', { after: 1500 });
        await type(page, '#txn-payee', 'Big Box Store');
        await type(page, '#txn-amount', '-120');
        await click(page, '#toggle-splits-btn', { after: 1800 });

        const rows = page.locator('#splits-list .split-row');
        await pick(page, rows.nth(0).locator('.split-category'), 'Groceries');
        await type(page, rows.nth(0).locator('.split-amount'), '-80');
        await pick(page, rows.nth(1).locator('.split-category'), 'Household');
        await type(page, rows.nth(1).locator('.split-amount'), '-40');
        await hover(page, '#splits-editor', { after: 2500 });

        await click(page, '#save-txn-btn', { after: 2500 });
        await hover(page, '#register-tbody tr', { after: 3000 });
    },
    cleanup: (page) => cleanupByName(page, { accounts: [ACCOUNT], groups: [GROUP], payees: ['Big Box Store'] }),
};
