const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

process.env.sessionSecret = process.env.sessionSecret || 'test-session-secret';

const Account = require('../models/account');
const Transaction = require('../models/transaction');
const controller = require('../controllers/importController');
const { parseCsv } = require('../services/import/csvImport');
const { csvImportedId } = require('../services/import/dedupe');
const { fakeRes } = require('./helpers');
const db = require('./dbHelpers');

// A CSV has no bank id, so two genuinely identical rows (two $5.00 coffees, same shop, same day) used to share one. A full
// re-import was fine, but an overlapping export, the normal way people import, took the second purchase for a duplicate of the
// first and silently never imported it. Repeats are now numbered within a file, as OFX already did.

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(db.reset);

const csv = (...lines) => Buffer.from(`Date,Payee,Amount\n${lines.join('\n')}\n`);
const COFFEE = '2026-03-05,Corner Cafe,-5.00';
const LUNCH = '2026-03-05,Deli,-12.00';
const BOOKS = '2026-03-07,Bookshop,-20.00';

async function world() {
    const owner = db.newOwner();
    const account = await Account.create({ owner, name: 'Checking' });
    return { owner, account };
}

async function importFile(owner, account, buffer) {
    const p = fakeRes();
    await controller.preview({ file: { buffer }, body: { accountId: String(account._id), format: 'csv' }, session: { userId: owner } }, p);
    assert.equal(p.statusCode, 200, JSON.stringify(p.body));
    if (p.body.rows.length === 0) return { created: 0, duplicates: p.body.duplicateCount };
    const c = fakeRes();
    await controller.commit({ body: { accountId: String(account._id), previewAccountId: String(account._id), rows: p.body.rows }, session: { userId: owner } }, c);
    assert.ok([200, 201].includes(c.statusCode), JSON.stringify(c.body));
    return { created: c.body.created, duplicates: p.body.duplicateCount };
}

const stored = (account) => Transaction.countDocuments({ account: account._id });

test('the first of identical rows keeps the plain id, and each repeat is numbered', () => {
    const { rows } = parseCsv(csv(COFFEE, LUNCH, COFFEE, COFFEE), 'acct1');
    const plain = csvImportedId('acct1', { date: rows[0].date, amountCents: -500, payeeName: 'Corner Cafe' });

    assert.deepEqual(rows.map((r) => r.importedId.replace(plain, 'COFFEE')), ['COFFEE', rows[1].importedId, 'COFFEE:2', 'COFFEE:3']);
    assert.equal(rows[0].importedId, plain, 'ids already stored stay valid');
    assert.equal(new Set(rows.map((r) => r.importedId)).size, 4);
});

test('rows that are not identical are not numbered', () => {
    const { rows } = parseCsv(csv(COFFEE, LUNCH, BOOKS), 'acct1');
    assert.ok(rows.every((r) => /^[0-9a-f]{40}$/.test(r.importedId)));
});

test('two identical rows in one file are both imported, and importing the file again adds nothing', async () => {
    const { owner, account } = await world();
    const file = csv(COFFEE, COFFEE);

    assert.equal((await importFile(owner, account, file)).created, 2);
    const again = await importFile(owner, account, file);

    assert.equal(again.created, 0);
    assert.equal(again.duplicates, 2);
    assert.equal(await stored(account), 2);
});

test('an overlapping export taken after the second coffee posted adds exactly that one', async () => {
    const { owner, account } = await world();
    await importFile(owner, account, csv(COFFEE, LUNCH));   // taken before the second coffee posted
    assert.equal(await stored(account), 2);

    const next = await importFile(owner, account, csv(COFFEE, COFFEE, LUNCH));

    assert.equal(next.created, 1, 'the second coffee, not both');
    assert.equal(next.duplicates, 2);
    assert.equal(await stored(account), 3);
});

test('a later file with a stored identical pair plus something new creates only the new row', async () => {
    const { owner, account } = await world();
    await importFile(owner, account, csv(COFFEE, COFFEE));

    const next = await importFile(owner, account, csv(COFFEE, COFFEE, BOOKS));

    assert.equal(next.created, 1);
    assert.equal(next.duplicates, 2);
    assert.equal(await stored(account), 3);
});

test('a stored pair and a third identical purchase on a later export adds the third', async () => {
    const { owner, account } = await world();
    await importFile(owner, account, csv(COFFEE, COFFEE));

    const next = await importFile(owner, account, csv(COFFEE, COFFEE, COFFEE));

    assert.equal(next.created, 1);
    assert.equal(await stored(account), 3);
});

test('numbered ids survive the commit into the account they were previewed for', async () => {
    const { owner, account } = await world();
    await importFile(owner, account, csv(COFFEE, COFFEE));

    const ids = (await Transaction.find({ account: account._id }).lean()).map((t) => t.importedId).sort();

    assert.equal(ids.length, 2);
    assert.ok(ids.some((id) => /^[0-9a-f]{40}$/.test(id)));
    assert.ok(ids.some((id) => /^[0-9a-f]{40}:2$/.test(id)));
});

test('the same identical rows in another account are not duplicates', async () => {
    const { owner, account } = await world();
    const other = await Account.create({ owner, name: 'Savings' });
    await importFile(owner, account, csv(COFFEE, COFFEE));

    const there = await importFile(owner, other, csv(COFFEE, COFFEE));

    assert.equal(there.created, 2);
});

// Before 1.9.23 nothing numbered the repeats: a pair imported then was stored as two rows carrying the same plain id and
// none with `:2`. These start from that stored shape, written directly, not through the current import code.
async function storePreNumberingPair(owner, account, line = COFFEE) {
    const { rows } = parseCsv(csv(line), String(account._id));
    const plain = rows[0].importedId;
    await Transaction.collection.insertMany([0, 1].map(() => ({
        _id: new (require('mongoose').Types.ObjectId)(), owner, account: account._id, date: new Date(rows[0].date),
        amountCents: rows[0].amountCents, importedId: plain, cleared: 'cleared', createdAt: new Date(), updatedAt: new Date()
    })));
    return plain;
}

test('a pair stored before the repeats were numbered is not imported again from the same file', async () => {
    const { owner, account } = await world();
    const plain = await storePreNumberingPair(owner, account);

    const again = await importFile(owner, account, csv(COFFEE, COFFEE));

    assert.equal(again.created, 0);
    assert.equal(again.duplicates, 2);
    assert.equal(await stored(account), 2);
    assert.equal(await Transaction.countDocuments({ account: account._id, importedId: plain }), 2, 'stored rows are left as they were');
});

test('a pre-numbering pair plus something new in an overlapping file adds only the new row', async () => {
    const { owner, account } = await world();
    await storePreNumberingPair(owner, account);

    const next = await importFile(owner, account, csv(COFFEE, COFFEE, BOOKS));

    assert.equal(next.created, 1);
    assert.equal(next.duplicates, 2);
    assert.equal(await stored(account), 3);
});

test('a pre-numbering pair and a genuine third identical purchase adds the third, once', async () => {
    const { owner, account } = await world();
    await storePreNumberingPair(owner, account);

    const next = await importFile(owner, account, csv(COFFEE, COFFEE, COFFEE));
    assert.equal(next.created, 1);
    assert.equal(await stored(account), 3);

    const again = await importFile(owner, account, csv(COFFEE, COFFEE, COFFEE));
    assert.equal(again.created, 0);
    assert.equal(await stored(account), 3);
});

test('a single row stored before the numbering still makes a pair add exactly one', async () => {
    const { owner, account } = await world();
    await importFile(owner, account, csv(COFFEE));

    const next = await importFile(owner, account, csv(COFFEE, COFFEE));

    assert.equal(next.created, 1);
    assert.equal(await stored(account), 2);
});

test('the same hash in another account does not count toward this one', async () => {
    const { owner, account } = await world();
    const other = await Account.create({ owner, name: 'Savings' });
    await storePreNumberingPair(owner, other);

    const here = await importFile(owner, account, csv(COFFEE, COFFEE));

    assert.equal(here.created, 2);
});
