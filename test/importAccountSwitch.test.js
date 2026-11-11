const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

process.env.sessionSecret = process.env.sessionSecret || 'test-session-secret';

const Account = require('../models/account');
const Transaction = require('../models/transaction');
const controller = require('../controllers/importController');
const { importedIdForAccount, csvImportedId } = require('../services/import/dedupe');
const { fakeRes } = require('./helpers');
const db = require('./dbHelpers');

// A preview builds import ids that embed the account it was run for. When the account picker changed before the commit, the
// rows were saved into B under A's ids: a later import into A saw them as already imported, and one into B added a second copy.

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(db.reset);

const ofx = (fitid) => Buffer.from(`<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST><STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260105000000<TRNAMT>-4.50<FITID>${fitid}<NAME>Coffee<MEMO>m</STMTTRN><STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260106000000<TRNAMT>-20.00<FITID>${fitid}2<NAME>Groceries<MEMO>m</STMTTRN></BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`);
const CSV = Buffer.from('Date,Payee,Amount\n2026-01-05,Coffee,-4.50\n2026-01-06,Groceries,-20.00\n');

async function world() {
    const owner = db.newOwner();
    const a = await Account.create({ owner, name: 'A' });
    const b = await Account.create({ owner, name: 'B' });
    return { owner, a, b };
}

const preview = async (owner, account, buffer, format) => {
    const res = fakeRes();
    await controller.preview({ file: { buffer }, body: { accountId: String(account._id), format }, session: { userId: owner } }, res);
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    return res.body;
};
const commit = async (owner, body) => {
    const res = fakeRes();
    await controller.commit({ body, session: { userId: owner } }, res);
    return res;
};
const idsIn = async (account) => (await Transaction.find({ account: account._id }).lean()).map((t) => t.importedId).sort();

test('OFX rows previewed for A and committed into B are saved under B\'s ids', async () => {
    const { owner, a, b } = await world();
    const { rows } = await preview(owner, a, ofx('F'), 'ofx');
    assert.ok(rows.every((r) => r.importedId.startsWith(`ofx:${a._id}:`)), 'sanity: the preview ids are for A');

    const res = await commit(owner, { accountId: String(b._id), rows });

    assert.equal(res.body.created, 2, JSON.stringify(res.body));
    assert.deepEqual(await idsIn(b), [`ofx:${b._id}:F`, `ofx:${b._id}:F2`]);
    assert.deepEqual(await idsIn(a), []);
});

test('after that, the same file imports into A normally, and into B it is recognized as already there', async () => {
    const { owner, a, b } = await world();
    const first = await preview(owner, a, ofx('F'), 'ofx');
    await commit(owner, { accountId: String(b._id), rows: first.rows });

    const intoA = await preview(owner, a, ofx('F'), 'ofx');
    assert.equal(intoA.rows.length, 2, 'A\'s import is not suppressed by the rows now in B');
    assert.equal(intoA.duplicateCount, 0);

    const intoB = await preview(owner, b, ofx('F'), 'ofx');
    assert.equal(intoB.rows.length, 0, 'B does not get a second copy');
    assert.equal(intoB.duplicateCount, 2);
});

test('a CSV preview for A committed into B is refused when the client says which account it previewed', async () => {
    const { owner, a, b } = await world();
    const { rows } = await preview(owner, a, CSV, 'csv');

    const res = await commit(owner, { accountId: String(b._id), previewAccountId: String(a._id), rows });

    assert.equal(res.statusCode, 400);
    assert.match(res.body.error, /different account/);
    assert.equal(await Transaction.countDocuments({}), 0);
});

test('the same CSV commit into the account it was previewed for works, and a re-import adds nothing', async () => {
    const { owner, a } = await world();
    const { rows } = await preview(owner, a, CSV, 'csv');

    const res = await commit(owner, { accountId: String(a._id), previewAccountId: String(a._id), rows });
    assert.equal(res.body.created, 2, JSON.stringify(res.body));

    const again = await preview(owner, a, CSV, 'csv');
    assert.equal(again.rows.length, 0);
    assert.equal(again.duplicateCount, 2);
});

test('an id found on another account\'s row does not make an import skip a row', async () => {
    const { owner, a, b } = await world();
    const { rows } = await preview(owner, a, CSV, 'csv');
    await commit(owner, { accountId: String(a._id), previewAccountId: String(a._id), rows });

    // The same statement in the other account has different ids anyway; force the worst case, an identical id on a different account.
    const same = rows.map((r) => ({ ...r, importedId: rows[0].importedId }));
    const res = await commit(owner, { accountId: String(b._id), previewAccountId: String(b._id), rows: same.slice(0, 1) });

    assert.equal(res.body.created, 1, JSON.stringify(res.body));
    assert.equal(await Transaction.countDocuments({ account: b._id }), 1);
});

test('ids that no preview produces are dropped, and the rest are kept as they should be', () => {
    const acct = '0123456789abcdef01234567';
    assert.equal(importedIdForAccount(acct, 'simplefin:abc:t1'), null, 'a bank-sync id');
    assert.equal(importedIdForAccount(acct, 'stripe:txn_1'), null);
    assert.equal(importedIdForAccount(acct, 'anything'), null);
    assert.equal(importedIdForAccount(acct, ''), null);
    assert.equal(importedIdForAccount(acct, null), null);
    const csv = csvImportedId(acct, { date: '2026-01-05T00:00:00.000Z', amountCents: -450, payeeName: 'Coffee' });
    assert.equal(importedIdForAccount(acct, csv), csv, 'a CSV id is unchanged');
    assert.equal(importedIdForAccount(acct, 'ofx:ffffffffffffffffffffffff:ABC:2'), `ofx:${acct}:ABC:2`, 'the account segment is swapped, the repeat number kept');
    assert.equal(importedIdForAccount(acct, 'ofx:x:fitid-sha1:abcdef'), `ofx:${acct}:fitid-sha1:abcdef`);
});

test('an import id a client made up for a bank sync does not reach the stored row', async () => {
    const { owner, a } = await world();
    const res = await commit(owner, { accountId: String(a._id), rows: [{ date: '2026-01-05', payeeName: 'Coffee', amountCents: -450, importedId: 'simplefin:whatever:t1' }] });

    assert.equal(res.body.created, 1, JSON.stringify(res.body));
    assert.equal((await Transaction.findOne({ account: a._id }).lean()).importedId, null);
});
