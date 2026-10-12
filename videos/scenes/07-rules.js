const { click, type, pause, hover, pick, createCategories, cleanupByName } = require('../lib/record');

const GROUP = 'Everyday';
const RULE = 'Coffee shops';

// Rules: when a transaction's payee contains "coffee", put it in the Coffee category automatically.
// Creates a category first (unrecorded), and removes the rule and category afterwards.
module.exports = {
    name: '07-rules',
    async setup(page) {
        await createCategories(page, GROUP, ['Coffee']);
    },
    async record(page) {
        await page.goto('/rules');
        await pause(page, 1800);

        await click(page, '#new-rule-btn', { after: 1200 });
        await type(page, '#rule-name', RULE);

        // When…
        if (!(await page.locator('#conditions-list .cond-field').count())) await click(page, '#add-condition-btn', { after: 900 });
        await pick(page, '#conditions-list .cond-field', 'Payee');
        await pick(page, '#conditions-list .cond-operator', 'contains');
        await type(page, '#conditions-list .cond-value', 'coffee');

        // …then.
        if (!(await page.locator('#actions-list .action-type').count())) await click(page, '#add-action-btn', { after: 900 });
        await pick(page, '#actions-list .action-type', 'Set category');
        await pick(page, '#actions-list .action-value-category', 'Coffee');
        await hover(page, '#new-rule-form', { after: 2000 });

        await click(page, '#save-rule-btn', { after: 2500 });
        await hover(page, '#rules-tbody tr', { after: 2500 });
    },
    cleanup: (page) => cleanupByName(page, { rules: [RULE], groups: [GROUP] }),
};
