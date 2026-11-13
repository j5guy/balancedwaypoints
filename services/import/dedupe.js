const crypto = require('crypto');

// OFX's FITID is already a stable per-transaction id from the bank, so
// ofxImport.js uses it directly. CSV exports rarely include anything like
// that, so this derives a deterministic fallback from the fields that
// together make a transaction unique in practice — good enough to catch
// "re-imported the same date range twice", not a cryptographic guarantee.
function csvImportedId(accountId, { date, amountCents, payeeName }) {
    const key = `${accountId}|${date}|${amountCents}|${(payeeName || '').toLowerCase().trim()}`;
    return crypto.createHash('sha1').update(key).digest('hex');
}

// OFX/QFX files from some banks leave FITID out or blank. Without an id the re-import of the same statement (or an
// overlapping date range) would add every row again, so the id is derived from the row's content, like the CSV one but in
// its own `ofx:<account>:nofitid:` namespace so the two never collide. Identical rows within one file (two coffees, same
// day, same amount, same payee) are real purchases: parseOfx numbers the repeats (`...:2`), so each is kept once and a
// second import of the file still finds all of them.
function ofxFallbackImportedId(accountId, { date, amountCents, payeeName }) {
    const key = `${date}|${amountCents}|${(payeeName || '').toLowerCase().trim()}`;
    return `ofx:${accountId}:nofitid:${crypto.createHash('sha1').update(key).digest('hex')}`;
}

// A bank's FITID can be up to 255 characters; the import check allows 150 for an id, so a long one is shortened to a hash
// of itself rather than failing at commit.
const MAX_IMPORTED_ID = 150;
function ofxFitidImportedId(accountId, fitid) {
    const id = `ofx:${accountId}:${fitid}`;
    if (id.length <= MAX_IMPORTED_ID) return id;
    return `ofx:${accountId}:fitid-sha1:${crypto.createHash('sha1').update(String(fitid)).digest('hex')}`;
}

// The import id a row may carry when it is committed into `accountId`. A preview builds ids that embed the account it was run
// for, and the commit is a separate request, so an id can arrive for a different account than the rows go into (the account
// picker changed after the preview). Left alone, the rows were saved under the other account's id: a later import into that
// account then saw every row as "already imported" (the lookup was owner-wide), and one into this account added a second copy.
//  - an OFX id is rebuilt for this account (its account segment is swapped; the rest, the FITID or content hash and any
//    repeat number, is the row's own);
//  - a CSV id is a hash of the account and the row, so it can't be re-keyed here: the commit refuses a preview made for another
//    account instead (importController's previewAccountId);
//  - anything else is not an id a preview produces (a client could send a SimpleFIN or Stripe id to make a sync skip a real
//    transaction), so the row is imported without one.
const CSV_ID = /^[0-9a-f]{40}(:\d+)?$/; // the hash, plus `:n` on the nth identical row of a file (numberRepeatedIds)
const OFX_ID = /^ofx:[^:]+:([\s\S]*)$/;
function importedIdForAccount(accountId, importedId) {
    if (importedId === undefined || importedId === null || importedId === '') return null;
    const id = String(importedId);
    if (CSV_ID.test(id)) return id;
    const ofx = OFX_ID.exec(id);
    if (ofx) return `ofx:${accountId}:${ofx[1]}`;
    return null;
}

// accountId (optional) limits the lookup to that account: an id found on another account's row must not make an import into
// this one skip a row (and an id the row's own account lacks is not a duplicate).
// Two real purchases can be identical in everything an id is built from (two $5.00 coffees at one shop on one day). The first
// keeps the plain id and each repeat within the file gets `:2`, `:3`..., so every one is kept the first time and a later
// overlapping export (one taken before the second coffee posted, or ending that day) matches the stored first one but not the
// new second one. Ids already stored stay valid: the first occurrence is unchanged, and partitionNewRows below also
// recognizes the repeats of a pair stored before the numbering existed. `eligible(row)` limits it to rows whose id
// was derived from their content (an OFX row with a bank FITID has an id that is already unique).
function numberRepeatedIds(rows, eligible = () => true) {
    const seen = new Map();
    for (const row of rows) {
        if (!row.importedId || !eligible(row)) continue;
        const n = (seen.get(row.importedId) || 0) + 1;
        seen.set(row.importedId, n);
        if (n > 1) row.importedId = `${row.importedId}:${n}`;
    }
    return rows;
}

// A CSV id: the hash, plus `:n` on the nth identical row of a file.
const CSV_REPEAT = /^([0-9a-f]{40})(?::(\d+))?$/;

// Before 1.9.23 nothing numbered the repeats: two identical coffees in one file were both stored with the plain hash `X`
// and none with `X:2`. Importing that file again now builds `X` and `X:2`, and `X:2` matches nothing stored, so it would be
// added a third time. So a numbered CSV id counts as already imported when the account holds at least that many rows that
// carry the hash, plain or numbered: `X:2` is existing once two such rows are stored, whichever way they got their ids.
// Stored data is left as it is; this is the same answer for ids stored before and after the numbering.
async function partitionNewRows(rows, transactionsDb, ownerId, accountId = null) {
    const wanted = new Set();
    const highestRepeat = new Map(); // CSV hash -> the highest repeat number this file has for it
    for (const row of rows) {
        if (!row.importedId) continue;
        wanted.add(row.importedId);
        const csv = CSV_REPEAT.exec(row.importedId);
        if (csv) highestRepeat.set(csv[1], Math.max(highestRepeat.get(csv[1]) || 1, Number(csv[2] || 1)));
    }
    for (const [hash, highest] of highestRepeat) {
        wanted.add(hash);
        for (let n = 2; n <= highest; n++) wanted.add(`${hash}:${n}`);
    }

    const existing = await transactionsDb.findByImportedIds([...wanted], ownerId, accountId);
    const existingIds = new Set(existing.map(t => t.importedId));
    const storedWithHash = new Map();
    for (const t of existing) {
        const csv = CSV_REPEAT.exec(t.importedId || '');
        if (csv) storedWithHash.set(csv[1], (storedWithHash.get(csv[1]) || 0) + 1);
    }
    const alreadyImported = (row) => {
        if (existingIds.has(row.importedId)) return true;
        const csv = CSV_REPEAT.exec(row.importedId || '');
        return !!csv && Number(csv[2] || 1) <= (storedWithHash.get(csv[1]) || 0);
    };

    const newRows = rows.filter(r => !alreadyImported(r));
    return { newRows, duplicateCount: rows.length - newRows.length };
}

module.exports = { csvImportedId, ofxFallbackImportedId, ofxFitidImportedId, importedIdForAccount, numberRepeatedIds, partitionNewRows };
