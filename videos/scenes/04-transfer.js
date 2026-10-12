const { click, type, pause, hover, pick, createAccount, cleanupByName } = require('../lib/record');

const FROM = 'Demo Checking';
const TO = 'Demo Savings';

// A transfer between two accounts, from the register's full form. The money leaves one account and is entered
// in the other automatically. Creates the two accounts first, and removes them afterwards.
module.exports = {
    name: '04-transfer',
    async setup(page, state) {
        state.from = await createAccount(page, { name: FROM, balance: 2000 });
        state.to = await createAccount(page, { name: TO, type: 'savings', balance: 500 });
    },
    async record(page, state) {
        await page.goto(`/accounts/${state.from}`);
        await pause(page, 2000);

        // The top row is for everyday entries; transfers and splits use the full form.
        await click(page, '#qa-full-form-btn', { after: 1500 });
        await click(page, '#txn-is-transfer', { after: 1500 });
        await pick(page, '#txn-transfer-account', TO);
        await hover(page, '#txn-transfer-hint', { after: 1800 });
        await type(page, '#txn-amount', '300');
        await type(page, '#txn-notes', 'Move to savings');
        await click(page, '#save-txn-btn', { after: 2500 });
        await hover(page, '#account-balance', { after: 2000 });
        await hover(page, '#register-tbody tr', { after: 2000 });

        // And the other side is already there.
        await page.goto(`/accounts/${state.to}`);
        await pause(page, 2000);
        await hover(page, '#account-balance', { after: 2000 });
        await hover(page, '#register-tbody tr', { after: 2500 });
    },
    cleanup: (page) => cleanupByName(page, { accounts: [FROM, TO] }),
};
