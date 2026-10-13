// Shared helpers for the how-to video scenes.
//
// Each scene is a plain async function (page, state) that drives the site the
// way a person would: a visible cursor glides to each control, text is typed
// at reading speed, and there are deliberate pauses so the silent clip is easy
// to narrate over. `run()` handles the browser, 1080p recording and file naming.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { chromium } = require('@playwright/test');

const BASE_URL = process.env.E2E_BASE_URL || 'http://localhost:5570';
const OUT_DIR = path.join(__dirname, '..', 'out');
const SIZE = { width: 1920, height: 1080 };
// Multiplies every pause — set VIDEO_PACE=1.5 for a slower, more narration-friendly take.
const PACE = Number(process.env.VIDEO_PACE || 1);

const CURSOR_SCRIPT = () => {
    // Playwright's mouse is invisible in recordings; draw a dot that follows it.
    window.addEventListener('DOMContentLoaded', () => {
        const dot = document.createElement('div');
        dot.style.cssText = 'position:fixed;z-index:2147483647;width:26px;height:26px;margin:-13px 0 0 -13px;' +
            'border-radius:50%;background:rgba(255,196,0,.55);border:2px solid #d18b00;pointer-events:none;' +
            'transition:transform .1s;left:-50px;top:-50px';
        document.documentElement.appendChild(dot);
        window.addEventListener('mousemove', e => { dot.style.left = e.clientX + 'px'; dot.style.top = e.clientY + 'px'; }, true);
        window.addEventListener('mousedown', () => { dot.style.transform = 'scale(.65)'; }, true);
        window.addEventListener('mouseup', () => { dot.style.transform = 'scale(1)'; }, true);
    });
};

const pause = (page, ms = 800) => page.waitForTimeout(ms * PACE);

const locate = (page, target) => (typeof target === 'string' ? page.locator(target).first() : target.first());

// Glide the cursor to an element, then click it.
async function click(page, target, { after = 600 } = {}) {
    const loc = locate(page, target);
    await loc.scrollIntoViewIfNeeded();
    const box = await loc.boundingBox();
    if (!box) throw new Error('Cannot click: element has no bounding box');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 25 });
    await pause(page, 250);
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await pause(page, after);
}

// Click into a field and type at a human pace.
async function type(page, target, text, { after = 500, delay = 70 } = {}) {
    const loc = locate(page, target);
    await click(page, loc, { after: 150 });
    await loc.fill('');
    await loc.pressSequentially(text, { delay });
    await pause(page, after);
}

// Rest the cursor on something so the viewer's eye goes there (no click).
async function hover(page, target, { after = 900 } = {}) {
    const loc = locate(page, target);
    await loc.scrollIntoViewIfNeeded();
    const box = await loc.boundingBox();
    if (!box) return;
    await page.mouse.move(box.x + Math.min(box.width / 2, 200), box.y + box.height / 2, { steps: 25 });
    await pause(page, after);
}

// Smooth-scroll an element to the middle of the screen, then hold.
async function scrollTo(page, target, { after = 1200 } = {}) {
    await locate(page, target).evaluate(el => el.scrollIntoView({ behavior: 'smooth', block: 'center' }));
    await pause(page, after);
}

// Choose an option in a <select> by (part of) its visible text, the way a person would read the list.
async function pick(page, select, text, { after = 700 } = {}) {
    const loc = locate(page, select);
    await click(page, loc, { after: 300 });
    const value = await loc.evaluate((el, t) => {
        const wanted = t.toLowerCase();
        const option = [...el.options].find(o => o.textContent.toLowerCase().includes(wanted));
        return option ? option.value : null;
    }, text);
    if (value === null) throw new Error(`No option containing "${text}" in ${typeof select === 'string' ? select : 'the list'}`);
    await loc.selectOption(value);
    await pause(page, after);
}

// With E2E_DEMO=1 the site is a Balanced running in demo mode: instead of a login, press "Start the demo", which makes
// a private account already filled with sample accounts, budgets, transactions, rules and schedules. One demo account is
// made per run and shared by every scene (the demo start is rate-limited, and it keeps the data the same across clips).
let demoCookies = null;
async function startDemo(page) {
    if (demoCookies) {
        await page.context().addCookies(demoCookies);
        await page.goto('/dashboard');
        await page.waitForLoadState('networkidle');
        return;
    }
    await page.goto('/demo');
    await page.locator('button:has-text("Start the demo")').click();
    await page.waitForURL(url => !url.pathname.startsWith('/demo'), { timeout: 30000 });
    await page.waitForLoadState('networkidle');
    demoCookies = await page.context().cookies();
}

async function login(page) {
    if (process.env.E2E_DEMO === '1') return startDemo(page);
    const email = process.env.E2E_EMAIL || process.env.E2E_USERNAME;
    const password = process.env.E2E_PASSWORD;
    if (!email || !password) throw new Error('Set E2E_EMAIL and E2E_PASSWORD in .env');
    await page.goto('/auth/login');
    await page.locator('#email').fill(email);
    await page.locator('#password').fill(password);
    await page.locator('#login-submit').click();
    await page.waitForURL(url => !url.pathname.startsWith('/auth/'), { timeout: 20000 });
    await page.waitForLoadState('networkidle');
}

// Calls the app's own JSON API from inside the signed-in page (so the CSRF token is handled for us).
// Used for unrecorded setup and cleanup only, never on camera.
async function api(page, method, url, body) {
    const ready = await page.evaluate(() => !!(window.BWApi && window.BWApi.apiFetch)).catch(() => false);
    if (!ready) {
        await page.goto('/dashboard');
        await page.waitForLoadState('networkidle');
    }
    return page.evaluate(({ method, url, body }) => window.BWApi.apiFetch(url, { method, body }), { method, url, body });
}

// Dates as yyyy-mm-dd, relative to today (negative = in the past).
const isoDate = (offsetDays = 0) => {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

// ── Demo data helpers (setup and cleanup) ───────────────────────────────────

const cents = (dollars) => Math.round(dollars * 100);

async function createAccount(page, { name = 'Demo Checking', type = 'checking', balance = 0, onBudget = true } = {}) {
    const a = await api(page, 'POST', '/api/accounts', { name, type, startingBalanceCents: cents(balance), onBudget });
    return a.id;
}

// A category group with the named categories; returns { groupId, categories: { name: id } }
async function createCategories(page, groupName, names) {
    const group = await api(page, 'POST', '/api/category-groups', { name: groupName, isIncome: false });
    const categories = {};
    for (const name of names) {
        const c = await api(page, 'POST', '/api/categories', { name, group: group.id });
        categories[name] = c.id;
    }
    return { groupId: group.id, categories };
}

// The id of a payee, creating it the first time (a name used twice is the same payee)
async function payeeId(page, name) {
    try {
        return (await api(page, 'POST', '/api/payees', { name })).id;
    } catch (e) {
        const { payees } = await api(page, 'GET', '/api/payees');
        const found = payees.find(p => p.name.toLowerCase() === name.toLowerCase());
        if (!found) throw e;
        return found.id;
    }
}

async function addTransaction(page, { account, date, amount, payee, category, notes }) {
    const body = { account, date: date || isoDate(), amountCents: cents(amount), cleared: 'cleared', notes: notes || '' };
    if (payee) body.payee = await payeeId(page, payee);
    if (category) body.category = category;
    return api(page, 'POST', '/api/transactions', body);
}

// Removes what a scene created, by name. Best effort: a failure is reported, never thrown.
async function cleanupByName(page, { accounts = [], groups = [], payees = [], rules = [], schedules = [] } = {}) {
    const attempt = async (what, fn) => { try { await fn(); } catch (e) { console.warn(`cleanup: ${what}: ${e.message}`); } };
    const names = (list) => new Set(list.map(n => n.toLowerCase()));

    for (const [kind, wanted] of [['rules', rules], ['schedules', schedules]]) {
        if (!wanted.length) continue;
        await attempt(kind, async () => {
            const res = await api(page, 'GET', `/api/${kind}`);
            const items = Array.isArray(res) ? res : (res[kind] || []);
            for (const it of items.filter(i => names(wanted).has(String(i.name || '').toLowerCase()))) {
                await api(page, 'DELETE', `/api/${kind}/${it.id}`);
            }
        });
    }
    if (payees.length) {
        await attempt('payees', async () => {
            const { payees: all } = await api(page, 'GET', '/api/payees');
            for (const p of all.filter(p => names(payees).has(p.name.toLowerCase()))) await api(page, 'DELETE', `/api/payees/${p.id}`);
        });
    }
    if (accounts.length) {
        await attempt('accounts', async () => {
            const { accounts: all } = await api(page, 'GET', '/api/accounts');
            for (const a of all.filter(a => names(accounts).has(a.name.toLowerCase()))) await api(page, 'DELETE', `/api/accounts/${a.id}/force`);
        });
    }
    if (groups.length) {
        await attempt('category groups', async () => {
            const [{ categoryGroups }, { categories }] = await Promise.all([api(page, 'GET', '/api/category-groups'), api(page, 'GET', '/api/categories')]);
            for (const g of categoryGroups.filter(g => names(groups).has(g.name.toLowerCase()))) {
                for (const c of categories.filter(c => String((c.group && c.group.id) || c.group) === String(g.id))) {
                    await attempt(`category ${c.name}`, () => api(page, 'DELETE', `/api/categories/${c.id}`));
                }
                await api(page, 'DELETE', `/api/category-groups/${g.id}`);
            }
        });
    }
}

// A month's worth of believable sample data for the report and dashboard scenes: two accounts, a few
// categories, and a spread of spending plus a paycheck. Names are fixed so cleanupDemoBudget can find them.
const DEMO = {
    accounts: ['Demo Checking', 'Demo Savings'],
    group: 'Demo Everyday',
    payees: ['Fresh Market', 'Corner Coffee', 'Gas Station', 'Electric Company', 'Landlord', 'Demo Paycheck']
};

async function seedDemoBudget(page) {
    const checking = await createAccount(page, { name: DEMO.accounts[0], balance: 1500 });
    await createAccount(page, { name: DEMO.accounts[1], type: 'savings', balance: 6000 });
    const { categories } = await createCategories(page, DEMO.group, ['Groceries', 'Coffee', 'Gas', 'Utilities', 'Rent']);
    // Give each category a monthly amount, so the Budget page shows real figures
    const month = isoDate(0).slice(0, 7);
    const planned = { Groceries: 450, Coffee: 40, Gas: 120, Utilities: 150, Rent: 1200 };
    for (const [name, dollars] of Object.entries(planned)) {
        await api(page, 'PUT', `/api/budgets/${month}/${categories[name]}`, { assignedCents: cents(dollars) });
    }
    const spend = [
        [-3, 'Fresh Market', 'Groceries', -86.40], [-8, 'Fresh Market', 'Groceries', -64.15], [-14, 'Fresh Market', 'Groceries', -102.30],
        [-2, 'Corner Coffee', 'Coffee', -4.75], [-6, 'Corner Coffee', 'Coffee', -5.25], [-11, 'Corner Coffee', 'Coffee', -4.75],
        [-5, 'Gas Station', 'Gas', -42.60], [-15, 'Gas Station', 'Gas', -39.90],
        [-9, 'Electric Company', 'Utilities', -118.20], [-12, 'Landlord', 'Rent', -1200.00],
    ];
    for (const [day, payee, category, amount] of spend) {
        await addTransaction(page, { account: checking, date: isoDate(day), payee, category: categories[category], amount });
    }
    await addTransaction(page, { account: checking, date: isoDate(-13), payee: 'Demo Paycheck', amount: 2650 });
    return { checking };
}

const cleanupDemoBudget = (page) => cleanupByName(page, { accounts: DEMO.accounts, groups: [DEMO.group], payees: DEMO.payees });

// The site menu is a hamburger on every screen size; open it when a scene wants to show it.
async function openMenu(page) {
    if (await page.locator('#nav-menu').isHidden()) await click(page, '#nav-menu-toggle', { after: 900 });
}

// Opens the Admin home, or stops right away with a plain explanation if the E2E account isn't an admin.
async function gotoAdmin(page) {
    const res = await page.goto('/admin');
    if ((res && res.status() === 403) || /Admin access required/i.test(await page.locator('body').innerText())) {
        throw new Error(`${process.env.E2E_EMAIL || process.env.E2E_USERNAME} is not an admin: the admin scenes need an account with admin access.`);
    }
}

// Run a scene: unrecorded setup (logged in), then the recorded scene, then unrecorded cleanup.
//   scene = { name, setup?(page, state), record(page, state), cleanup?(page, state) }
async function run(scene) {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const browser = await chromium.launch({ headless: process.env.VIDEO_HEADED !== '1' });
    const state = {};
    const opts = { baseURL: BASE_URL, ignoreHTTPSErrors: true, viewport: SIZE };

    // Login state is captured once so the recorded clip starts already signed in.
    const boot = await browser.newContext(opts);
    const bootPage = await boot.newPage();
    await login(bootPage);
    if (scene.setup) await scene.setup(bootPage, state);
    const storageState = await boot.storageState();
    await boot.close();

    const tmpDir = path.join(OUT_DIR, `.tmp-${scene.name}`);
    const rec = await browser.newContext({ ...opts, storageState, recordVideo: { dir: tmpDir, size: SIZE } });
    await rec.addInitScript(CURSOR_SCRIPT);
    const page = await rec.newPage();
    let failure;
    try {
        await scene.record(page, state);
        await pause(page, 1500);
    } catch (e) {
        failure = e;
    }
    const video = page.video();
    await rec.close();
    const dest = path.join(OUT_DIR, `${scene.name}.webm`);
    await video.saveAs(dest);
    fs.rmSync(tmpDir, { recursive: true, force: true });

    if (scene.cleanup) {
        const c = await browser.newContext({ ...opts, storageState });
        try { await scene.cleanup(await c.newPage(), state); } catch (e) { console.warn('cleanup failed:', e.message); }
        await c.close();
    }
    await browser.close();
    if (failure) { console.error(`✗ ${scene.name} failed (partial clip at ${dest})`); throw failure; }
    console.log(`✓ ${dest}`);
}

module.exports = {
    run, login, click, type, pause, hover, scrollTo, pick, api, isoDate, cents,
    createAccount, createCategories, addTransaction, cleanupByName, seedDemoBudget, cleanupDemoBudget, openMenu, gotoAdmin,
    OUT_DIR, BASE_URL
};
