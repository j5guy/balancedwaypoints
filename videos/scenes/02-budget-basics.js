const { click, type, pause, hover, createAccount, cleanupByName } = require('../lib/record');

const ACCOUNT = 'Demo Checking';
const GROUP = 'Monthly Bills';

// The Budget page: see what's Ready to Assign, add a category group, add categories, and give each some money.
// Creates a funded account first (unrecorded), and removes the group, categories and account afterwards.
module.exports = {
    name: '02-budget-basics',
    async setup(page) {
        await createAccount(page, { name: ACCOUNT, balance: 3000 });
    },
    async record(page) {
        await page.goto('/budget');
        await pause(page, 2000);
        await hover(page, '#rta-banner', { after: 3000 });

        await click(page, '#new-group-btn', { after: 1200 });
        await type(page, '#group-name', GROUP);
        await click(page, '#save-group-btn', { after: 2000 });

        // "+ category" asks for a name in a browser prompt.
        const section = page.locator('#budget-groups > *', { hasText: GROUP }).first();
        for (const name of ['Rent', 'Groceries']) {
            page.once('dialog', d => d.accept(name));
            await click(page, section.locator('[data-add-category]'), { after: 2000 });
        }

        // Give each category some of the money; the figure changes when you leave the field.
        const amounts = { 0: '1200', 1: '450' };
        for (const i of Object.keys(amounts)) {
            const input = page.locator('.assign-input').nth(Number(i));
            await type(page, input, amounts[i], { after: 300 });
            await page.keyboard.press('Tab');
            await pause(page, 1800);
        }
        await hover(page, '#rta-banner', { after: 3000 });
    },
    cleanup: (page) => cleanupByName(page, { accounts: [ACCOUNT], groups: [GROUP] }),
};
