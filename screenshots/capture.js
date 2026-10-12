// Desktop screenshots of the app, light and dark. (Balanced is designed for a desktop browser, so there are no phone or
// tablet sizes.)
//
//   npm run screenshots                          # every page, both themes
//   npm run screenshots -- budget register       # only these pages (names from the list below, no number)
//
// Pictures land in screenshots/out/desktop/<theme>/NN-page.png (gitignored).
// Options (environment): SHOT_THEMES=light,dark  SHOT_BROWSER=chromium|webkit  SHOT_FULLPAGE=0 (just what fits on screen)
//   SHOT_SETTLE=1500 (ms to wait after each page loads)  SHOT_ADMIN=0 (skip the admin pages)
// Needs the same .env as the videos (E2E_BASE_URL, E2E_EMAIL, E2E_PASSWORD). Two ways to get something worth photographing:
//   - E2E_DEMO=1 (best): point E2E_BASE_URL at a Balanced running in demo mode (DEMO_MODE=true, e.g. the demo site). It presses
//     "Start the demo" for a private account that already has accounts, budgets, transactions, rules and schedules. No login
//     needed, and nothing to clean up.
//   - Otherwise it signs in with E2E_EMAIL and E2E_PASSWORD and makes a month of its own sample data ("Demo ..." accounts,
//     categories and payees), removing it afterwards, so use an instance whose data doesn't matter.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { chromium, webkit } = require('@playwright/test');
const { login, seedDemoBudget, cleanupDemoBudget, BASE_URL } = require('../videos/lib/record');

const OUT = path.join(__dirname, 'out');
const SETTLE = Number(process.env.SHOT_SETTLE || 1500);
const FULL_PAGE = process.env.SHOT_FULLPAGE !== '0';
const ADMIN = process.env.SHOT_ADMIN !== '0';
const DEMO = process.env.E2E_DEMO === '1';

// A normal desktop browser window: 1440 x 900 CSS pixels, drawn at 2x so text stays crisp.
const DEVICE = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 };

// auth: false = shown signed out. admin: true = needs an admin account (skipped, with a note, if the login isn't one).
// `before` runs after the page loads (open a form, and so on).
const PAGES = (state) => [
    { name: 'login', path: '/auth/login', auth: false },
    { name: 'dashboard', path: '/dashboard' },
    { name: 'budget', path: '/budget' },
    { name: 'accounts', path: '/accounts' },
    { name: 'register', path: `/accounts/${state.checking}` },
    { name: 'register-full-form', path: `/accounts/${state.checking}`, before: (page) => page.click('#qa-full-form-btn') },
    {
        name: 'register-transfer', path: `/accounts/${state.checking}`,
        before: async (page) => { await page.click('#qa-full-form-btn'); await page.click('#txn-is-transfer'); }
    },
    {
        name: 'register-split', path: `/accounts/${state.checking}`,
        before: async (page) => { await page.click('#qa-full-form-btn'); await page.click('#toggle-splits-btn'); }
    },
    { name: 'payees', path: '/payees' },
    { name: 'rules', path: '/rules' },
    { name: 'schedules', path: '/schedules' },
    { name: 'import', path: '/imports' },
    { name: 'reports', path: '/reports' },
    { name: 'my-account', path: '/account' },
    { name: 'general', path: '/account/general' },
    { name: 'notifications', path: '/account/notifications' },
    { name: 'appearance', path: '/account/appearance' },
    { name: 'backups', path: '/account/backups' },
    { name: 'bank-sync', path: '/account/bank-sync' },
    { name: 'admin', path: '/admin', admin: true },
    { name: 'admin-users', path: '/admin/users', admin: true },
    { name: 'admin-settings', path: '/admin/settings', admin: true },
    { name: 'whats-new', path: '/whats-new' },
    { name: 'help', path: '/help' },
];

async function capture(browser, theme, pages, storageState, wanted) {
    const outDir = path.join(OUT, 'desktop', theme);
    fs.mkdirSync(outDir, { recursive: true });
    const base = { baseURL: BASE_URL, ignoreHTTPSErrors: true, colorScheme: theme, ...DEVICE };
    // The app remembers the theme in the browser, so set it before any page runs.
    const init = (t) => { try { localStorage.setItem('theme', t); } catch (e) { /* storage unavailable */ } };

    let n = 0;
    for (const spec of pages) {
        n++;
        if (wanted.length && !wanted.includes(spec.name)) continue;
        if (spec.admin && !ADMIN) continue;
        const context = await browser.newContext(spec.auth === false ? base : { ...base, storageState });
        await context.addInitScript(init, theme);
        const page = await context.newPage();
        try {
            await page.goto(spec.path, { waitUntil: 'networkidle' });
            if (spec.admin && /Admin access required/i.test(await page.locator('body').innerText())) {
                console.warn(`- ${theme}/${spec.name}: skipped (this login isn't an admin)`);
                await context.close();
                continue;
            }
            await page.waitForTimeout(SETTLE);
            if (spec.before) { await spec.before(page); await page.waitForTimeout(900); }
            const file = path.join(outDir, `${String(n).padStart(2, '0')}-${spec.name}.png`);
            await page.screenshot({ path: file, fullPage: FULL_PAGE });
            console.log(`✓ ${path.relative(__dirname, file)}`);
        } catch (e) {
            console.warn(`✗ ${theme}/${spec.name}: ${e.message.split('\n')[0]}`);
        }
        await context.close();
    }
}

(async () => {
    const themes = (process.env.SHOT_THEMES || 'light,dark').split(',').map(s => s.trim()).filter(Boolean);
    const wanted = process.argv.slice(2);

    const engine = process.env.SHOT_BROWSER === 'webkit' ? webkit : chromium;
    const browser = await engine.launch();

    // Sign in once and make the sample data, then reuse that login for every page.
    const boot = await browser.newContext({ baseURL: BASE_URL, ignoreHTTPSErrors: true, viewport: DEVICE.viewport });
    const bootPage = await boot.newPage();
    await login(bootPage);
    let state;
    try {
        if (DEMO) {
            // The demo account arrives with its own data: just find the checking account to open its register.
            const { accounts } = await bootPage.evaluate(() => window.BWApi.apiFetch('/api/accounts'));
            const checking = accounts.find(a => /checking/i.test(a.name)) || accounts[0];
            if (!checking) throw new Error('the demo account has no accounts (is the site really in demo mode?)');
            state = { checking: checking.id };
        } else {
            state = await seedDemoBudget(bootPage);
        }
    } catch (e) {
        await boot.close();
        await browser.close();
        throw new Error(`Could not make the sample data: ${e.message}`);
    }
    const storageState = await boot.storageState();
    await boot.close();

    try {
        for (const theme of themes) await capture(browser, theme, PAGES(state), storageState, wanted);
    } finally {
        if (!DEMO) {
            const clean = await browser.newContext({ baseURL: BASE_URL, ignoreHTTPSErrors: true, storageState });
            try { await cleanupDemoBudget(await clean.newPage()); } catch (e) { console.warn('cleanup failed:', e.message); }
            await clean.close();
        }
        await browser.close();
    }
    console.log(`\nDone. Pictures are in ${path.relative(process.cwd(), OUT)}`);
})().catch(e => { console.error(e.message); process.exit(1); });
