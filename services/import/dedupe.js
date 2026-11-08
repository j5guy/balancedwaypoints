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

async function partitionNewRows(rows, transactionsDb, ownerId) {
    const ids = rows.map(r => r.importedId).filter(Boolean);
    const existing = await transactionsDb.findByImportedIds(ids, ownerId);
    const existingIds = new Set(existing.map(t => t.importedId));
    return {
        newRows: rows.filter(r => !existingIds.has(r.importedId)),
        duplicateCount: rows.length - rows.filter(r => !existingIds.has(r.importedId)).length
    };
}

module.exports = { csvImportedId, ofxFallbackImportedId, ofxFitidImportedId, partitionNewRows };
