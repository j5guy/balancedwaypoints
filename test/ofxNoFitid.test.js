const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

process.env.sessionSecret = process.env.sessionSecret || 'test-session-secret';

const Account = require('../models/account');
const Transaction = require('../models/transaction');
const controller = require('../controllers/importController');
const { parseOfx } = require('../services/import/ofxImport');
const { fakeRes } = require('./helpers');
const db = require('./dbHelpers');

// FITID is optional in practice: some exports leave it out or blank. Such rows used to get no id at all, so the dedupe
// check never ran for them and every re-import of the same statement added the whole thing again.

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(db.reset);

const stmt = (date, amount, name, extra = '') => `<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>${date}000000<TRNAMT>${amount}${extra}<NAME>${name}<MEMO>memo</STMTTRN>`;
const ofx = (...blocks) => Buffer.from(`<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>${blocks.join('\n')}</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`);

async function world() {
    const owner = db.newOwner();
    const account = await Account.create({ owner, name: 'Checking' });
    return { owner, account };
}

async function preview(owner, account, buffer) {
    const res = fakeRes();
    await controller.preview({ file: { buffer }, body: { accountId: String(account._id), format: 'ofx' }, session: { userId: owner } }, res);
    return res;
}

async function commit(owner, account, rows) {
    const res = fakeRes();
    await controller.commit({ body: { accountId: String(account._id), rows }, session: { userId: owner } }, res);
    return res;
}

const importFile = async (owner, account, buffer) => {
    const p = await preview(owner, account, buffer);
    assert.equal(p.statusCode, 200);
    const c = await commit(owner, account, p.body.rows);
    return { preview: p.body, commit: c.body };
};

test('a row with no FITID gets an id derived from its content', () => {
    const { rows } = parseOfx(ofx(stmt('20260105', '-4.50', 'Coffee')), 'acct1');
    assert.match(rows[0].importedId, /^ofx:acct1:nofitid:[0-9a-f]{40}$/);
});

test('a blank FITID is treated like a missing one', () => {
    const { rows } = parseOfx(ofx(stmt('20260105', '-4.50', 'Coffee', '<FITID>')), 'acct1');
    assert.match(rows[0].importedId, /^ofx:acct1:nofitid:/);
});

test('a bank\'s own FITID is still used as it is', () => {
    const { rows } = parseOfx(ofx(stmt('20260105', '-4.50', 'Coffee', '<FITID>ABC123')), 'acct1');
    assert.equal(rows[0].importedId, 'ofx:acct1:ABC123');
});

test('the same statement imported twice adds nothing the second time', async () => {
    const { owner, account } = await world();
    const file = ofx(stmt('20260105', '-4.50', 'Coffee'), stmt('20260106', '-20.00', 'Groceries'));

    const first = await importFile(owner, account, file);
    assert.equal(first.preview.duplicateCount, 0);
    assert.equal(first.commit.created, 2);

    const second = await preview(owner, account, file);
    assert.equal(second.body.duplicateCount, 2, 'the preview reports both as already imported');
    assert.equal(second.body.rows.length, 0);
    assert.equal(await Transaction.countDocuments({ account: account._id }), 2);
});

test('an overlapping export only adds the rows that are new', async () => {
    const { owner, account } = await world();
    await importFile(owner, account, ofx(stmt('20260105', '-4.50', 'Coffee'), stmt('20260106', '-20.00', 'Groceries')));

    const next = await importFile(owner, account, ofx(stmt('20260106', '-20.00', 'Groceries'), stmt('20260107', '-9.99', 'Pharmacy')));

    assert.equal(next.preview.duplicateCount, 1);
    assert.equal(next.commit.created, 1);
    assert.equal(await Transaction.countDocuments({ account: account._id }), 3);
});

test('two identical purchases in one file are both kept, and neither is added again on a re-import', async () => {
    const { owner, account } = await world();
    const file = ofx(stmt('20260105', '-4.50', 'Coffee'), stmt('20260105', '-4.50', 'Coffee'));
    const ids = parseOfx(file, 'x').rows.map((r) => r.importedId);
    assert.notEqual(ids[0], ids[1], 'the repeat is numbered');

    const first = await importFile(owner, account, file);
    assert.equal(first.commit.created, 2);

    const again = await preview(owner, account, file);
    assert.equal(again.body.duplicateCount, 2);
    assert.equal(await Transaction.countDocuments({ account: account._id }), 2);
});

test('the same content in another account is not a duplicate', async () => {
    const { owner, account } = await world();
    const other = await Account.create({ owner, name: 'Savings' });
    const file = ofx(stmt('20260105', '-4.50', 'Coffee'));
    await importFile(owner, account, file);

    const there = await preview(owner, other, file);

    assert.equal(there.body.duplicateCount, 0);
    assert.equal(there.body.rows.length, 1);
});

test('an oversized payee or memo is cut to the limits instead of failing at commit', async () => {
    const { owner, account } = await world();
    const block = `<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260105000000<TRNAMT>-1.00<FITID>L1<NAME>${'N'.repeat(400)}<MEMO>${'M'.repeat(3000)}</STMTTRN>`;

    const result = await importFile(owner, account, ofx(block));

    assert.equal(result.commit.created, 1);
    assert.deepEqual(result.commit.errors, []);
});

test('a FITID too long for the id check is shortened to a hash of itself', () => {
    const long = 'F'.repeat(240);
    const { rows } = parseOfx(ofx(stmt('20260105', '-4.50', 'Coffee', `<FITID>${long}`)), 'acct1');
    assert.ok(rows[0].importedId.length <= 150);
    assert.match(rows[0].importedId, /^ofx:acct1:fitid-sha1:[0-9a-f]{40}$/);
    assert.equal(rows[0].importedId, parseOfx(ofx(stmt('20260105', '-4.50', 'Coffee', `<FITID>${long}`)), 'acct1').rows[0].importedId);
});
