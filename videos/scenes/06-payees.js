const { click, type, pause, hover, pick, createCategories, cleanupByName } = require('../lib/record');

const GROUP = 'Everyday';
const PAYEE = 'Corner Coffee';

// Payees: add one with a default category, so it is filled in whenever you pick that payee.
// Creates a category first (unrecorded), and removes the payee and category afterwards.
module.exports = {
    name: '06-payees',
    async setup(page) {
        await createCategories(page, GROUP, ['Coffee']);
    },
    async record(page) {
        await page.goto('/payees');
        await pause(page, 1800);

        await click(page, '#new-payee-btn', { after: 1200 });
        await type(page, '#payee-name', PAYEE);
        await pick(page, '#payee-default-category', 'Coffee');
        await type(page, '#payee-phone', '555-0142');
        await type(page, '#payee-address', '12 Main Street');
        await click(page, '#save-payee-btn', { after: 2500 });

        await hover(page, '#payees-tbody tr', { after: 2500 });
    },
    cleanup: (page) => cleanupByName(page, { payees: [PAYEE], groups: [GROUP] }),
};
