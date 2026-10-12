const fs = require('fs');
const path = require('path');
const { click, pause, hover, pick, isoDate, createAccount, cleanupByName, OUT_DIR } = require('../lib/record');

const ACCOUNT = 'Demo Checking';
const FILE = path.join(OUT_DIR, 'demo-bank-export.csv');

// Import: upload a bank's CSV export, preview what it contains, and import the transactions.
// Writes a small sample CSV to out/ first, creates an account (unrecorded), and removes the account afterwards.
module.exports = {
    name: '09-import-csv',
    async setup(page) {
        fs.mkdirSync(OUT_DIR, { recursive: true });
        fs.writeFileSync(FILE, [
            'Date,Description,Amount',
            `${isoDate(-9)},Electric Company,-92.10`,
            `${isoDate(-7)},Fresh Market,-63.47`,
            `${isoDate(-5)},Paycheck,1850.00`,
            `${isoDate(-3)},Corner Coffee,-4.75`,
            `${isoDate(-1)},Gas Station,-41.20`,
        ].join('\n') + '\n');
        await createAccount(page, { name: ACCOUNT, balance: 800 });
    },
    async record(page) {
        await page.goto('/imports');
        await pause(page, 1800);

        await pick(page, '#import-account', ACCOUNT);
        await pick(page, '#import-format', 'CSV');
        await hover(page, '#import-file', { after: 1200 });
        await page.locator('#import-file').setInputFiles(FILE);
        await pause(page, 1500);

        await click(page, '#preview-btn', { after: 2500 });
        await page.locator('#preview-section').waitFor({ state: 'visible' });
        await hover(page, '#preview-summary', { after: 2500 });
        await hover(page, '#preview-tbody', { after: 2500 });

        await click(page, '#commit-btn', { after: 3500 });
    },
    async cleanup(page) {
        try { fs.unlinkSync(FILE); } catch (e) { /* already gone */ }
        await cleanupByName(page, { accounts: [ACCOUNT], payees: ['Electric Company', 'Fresh Market', 'Paycheck', 'Corner Coffee', 'Gas Station'] });
    },
};
