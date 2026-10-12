const { click, pause, hover, scrollTo } = require('../lib/record');

// The What's new page, opened from the footer link: highlights of the latest releases, then notes for each.
// Read-only.
module.exports = {
    name: '16-whats-new',
    async record(page) {
        await page.goto('/dashboard');
        await pause(page, 1800);

        const link = page.locator('footer a[href="/whats-new"]');
        await scrollTo(page, link, { after: 1500 });
        await click(page, link, { after: 2500 });
        await page.waitForURL(/\/whats-new/);

        await hover(page, 'h2:has-text("Highlights")', { after: 3500 });
        await scrollTo(page, 'h2:has-text("Release notes")', { after: 3000 });

        const version = page.locator('.card h3 a').first();
        if (await version.count()) await click(page, version, { after: 3500 });
        await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' }));
        await pause(page, 3000);
    },
};
