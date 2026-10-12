const { click, type, pause, hover, createAccount, createCategories, cleanupByName } = require('../lib/record');

const ACCOUNT = 'Demo Checking';
const GROUP = 'Everyday';

// The register: type new transactions straight into the top row (payee, category, amount) and watch the
// balance change. Creates an account with a couple of categories first, and removes everything afterwards.
module.exports = {
    name: '03-add-transactions',
    async setup(page, state) {
        state.account = await createAccount(page, { name: ACCOUNT, balance: 1200 });
        await createCategories(page, GROUP, ['Groceries', 'Coffee']);
    },
    async record(page, state) {
        await page.goto(`/accounts/${state.account}`);
        await pause(page, 2000);
        await hover(page, '#account-balance', { after: 2000 });

        const entries = [
            { payee: 'Fresh Market', category: 'Groceries', amount: '-84.32' },
            { payee: 'Corner Coffee', category: 'Coffee', amount: '-4.75' },
            { payee: 'Paycheck', category: '', amount: '1850' },
        ];
        for (const e of entries) {
            await type(page, '#qa-payee', e.payee);
            if (e.category) await type(page, '#qa-category', e.category);
            await type(page, '#qa-amount', e.amount);
            await click(page, '#qa-add-btn', { after: 2200 });
        }
        await hover(page, '#account-balance', { after: 3000 });
        await hover(page, '#register-tbody tr', { after: 2000 });
    },
    cleanup: (page) => cleanupByName(page, { accounts: [ACCOUNT], groups: [GROUP], payees: ['Fresh Market', 'Corner Coffee', 'Paycheck'] }),
};
