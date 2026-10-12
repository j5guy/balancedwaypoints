const { click, pause, hover, scrollTo, gotoAdmin } = require('../lib/record');

// Admin → Users: the user list, and the Edit window (name, email, and the two ways to reset a password).
// Opens the window and closes it without saving anything. Needs an admin account.
module.exports = {
    name: '14-admin-users',
    async record(page) {
        await gotoAdmin(page);
        await pause(page, 1800);
        await click(page, 'a[href="/admin/users"]', { after: 2500 });

        await hover(page, '#users-tbody tr', { after: 2500 });
        await click(page, '#users-tbody tr [data-edit]', { after: 2000 });

        await hover(page, '#edit-user-email', { after: 1800 });
        await hover(page, '#edit-user-display-name', { after: 1800 });
        const passwordSection = page.locator('#edit-user-password-section');
        if (await passwordSection.isVisible()) {
            await scrollTo(page, '#reset-password-btn', { after: 2000 });
            await hover(page, '#reset-link-btn', { after: 2500 });
        }
        await click(page, '#cancel-edit-user-btn', { after: 1800 });
    },
};
