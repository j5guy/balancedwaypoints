const { parseCsv } = require('../services/import/csvImport');
const { parseOfx } = require('../services/import/ofxImport');
const { partitionNewRows, importedIdForAccount } = require('../services/import/dedupe');
const transactionsDb = require('../services/database/transactions');
const rulesDb = require('../services/database/rules');
const payeesDb = require('../services/database/payees');
const tagsDb = require('../services/database/tags');
const categoriesDb = require('../services/database/categories');
const projectsDb = require('../services/database/projects');
const categoryGroupsDb = require('../services/database/categoryGroups');
const { applyRules } = require('../services/rules/applyRules');
const accountsDb = require('../services/database/accounts');
const logger = require('../utils/logger');
const { LIMITS, firstProblem, checkInt, checkDate, checkText, isObjectId, friendlyError } = require('../utils/validate');

const MAX_COMMIT_ROWS = 5000;
// Imports being written right now, per person and account, so a double-click or an impatient retry can't run
// the same batch twice at once (the duplicate check below only sees rows that are already saved).
const importsInProgress = new Set();

// Parses the uploaded file and returns rows enriched with a duplicate flag
// and a rule-based category/tag suggestion — nothing is written to the
// database yet. The client reviews/edits these, then POSTs the confirmed
// set to /commit.
async function preview(req, res) {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    const { accountId, format } = req.body;
    if (!accountId) return res.status(400).json({ error: 'accountId is required' });
    if (!['csv', 'ofx'].includes(format)) return res.status(400).json({ error: 'format must be "csv" or "ofx"' });

    const parser = format === 'csv' ? parseCsv : parseOfx;
    const { rows, errors } = parser(req.file.buffer, accountId);
    if (rows.length === 0) return res.status(400).json({ error: 'No usable rows found', details: errors });

    const { newRows, duplicateCount } = await partitionNewRows(rows, transactionsDb, req.session.userId, accountId);
    const activeRules = await rulesDb.findActive(req.session.userId);
    const allCategories = await categoriesDb.list(req.session.userId, { includeArchived: true });

    const preview = await Promise.all(newRows.map(async (row) => {
        const suggestion = await applyRules(activeRules, { payee: row.payeeName, notes: row.notes, amountCents: row.amountCents });
        // Rules take priority; if none matched, fall back to the CSV's own
        // Category column when it names a category that already exists.
        let suggestedCategoryId = suggestion.categoryId;
        if (!suggestedCategoryId && row.categoryName) {
            const match = allCategories.find(c => c.name.toLowerCase() === row.categoryName.toLowerCase());
            if (match) suggestedCategoryId = match._id;
        }
        return { ...row, suggestedCategoryId, suggestedProjectId: suggestion.projectId, suggestedPayeeName: suggestion.payeeName, suggestedTagNames: suggestion.tagNames };
    }));

    res.json({ rows: preview, duplicateCount, errors });
}

// Always answers { created, duplicates, warnings, errors }: a row that can't be saved is reported in `errors`
// and the rest still import, so the client always learns what was written. Rows whose importedId is already
// saved (a retry of the same file) are skipped and counted in `duplicates`.
// Body: { accountId, previewAccountId, rows: [{ date, payeeName, amountCents, notes, importedId, categoryId, categoryName, categoryGroupName, tagNames }] }
// previewAccountId is the account the file was previewed for; the import ids in `rows` were built for it, so a commit into a
// different account is refused (see importedIdForAccount in services/import/dedupe.js).
async function commit(req, res) {
    const { accountId, rows, previewAccountId } = req.body || {};
    if (!accountId) return res.status(400).json({ error: 'accountId is required' });
    if (previewAccountId && String(previewAccountId) !== String(accountId)) {
        return res.status(400).json({ error: 'This preview was made for a different account than the one you are importing into. Preview the file again.' });
    }
    if (!Array.isArray(rows) || rows.length === 0) return res.status(400).json({ error: 'rows must be a non-empty array' });
    if (rows.length > MAX_COMMIT_ROWS) return res.status(400).json({ error: `Import at most ${MAX_COMMIT_ROWS} rows at a time` });

    const ownerId = req.session.userId;
    if (!(await accountsDb.findById(accountId, ownerId))) return res.status(404).json({ error: 'Account not found' });

    const lockKey = `${ownerId}:${accountId}`;
    if (importsInProgress.has(lockKey)) return res.status(409).json({ error: 'An import for this account is already running' });
    importsInProgress.add(lockKey);
    try {
        await commitRows(res, ownerId, accountId, rows);
    } finally {
        importsInProgress.delete(lockKey);
    }
}

async function commitRows(res, ownerId, accountId, allRows) {
    // Every row's import id is made to belong to the account the rows go into, and duplicates are looked up in that account only.
    const valid = allRows
        .filter((r) => r && typeof r === 'object' && (r.importedId === undefined || r.importedId === null || typeof r.importedId === 'string'))
        .map((r) => ({ ...r, importedId: importedIdForAccount(accountId, r.importedId) }));
    const { newRows: rows, duplicateCount } = await partitionNewRows(valid, transactionsDb, ownerId, accountId);

    // Every imported row would otherwise get the schema's default sortOrder
    // (Date.now() at the moment it's created) — since this loop creates rows
    // sequentially, that default increases with processing order, which is
    // backwards from what services/database/transactions.js's SORTS wants
    // for a same-date tiebreak (descending = earliest-in-the-batch shown
    // first). Assigning a strictly decreasing value up front, matching the
    // rows' own order (already the CSV's file order — see
    // services/import/dedupe.js's order-preserving filter), fixes that:
    // same-date rows now display in the same order they were in the file,
    // regardless of overall sort direction. Only relative order among rows
    // sharing the same date ever actually matters here (see the SORTS
    // comment), so a single shared, strictly-decreasing counter for the
    // whole batch is enough — no need to reset it per date.
    let sortOrder = Date.now();

    // payee/category resolution used to be un-guarded — any failure there
    // (a Mongo validation/cast error, an unexpected 11000 shape, etc.) would
    // still let the transaction itself get created moments later, just with
    // that field silently left null, and the client never learned anything
    // went wrong. Wrapping each resolution means a failure is visible (in
    // `warnings`, returned to the client, and logged with the actual row so
    // it's traceable server-side) instead of quietly dropping data.
    let created = 0;
    const warnings = [];
    const errors = [];
    for (const row of rows) {
        if (!row || typeof row !== 'object') {
            warnings.push('Skipped a row that was not valid');
            continue;
        }
        const rowLabel = String(row.payeeName || row.notes || row.date || '(unlabeled row)').slice(0, 80);

        // The client could send anything, so each row is checked before anything is created for it. A bad row
        // is skipped with a warning instead of aborting the batch after earlier rows were already saved.
        const tagNames = Array.isArray(row.tagNames) ? row.tagNames : [];
        const problem = firstProblem(
            checkDate('date', row.date),
            checkInt('amountCents', row.amountCents),
            checkText('payeeName', row.payeeName, { max: LIMITS.name }),
            checkText('notes', row.notes, { max: LIMITS.text }),
            checkText('importedId', row.importedId, { max: LIMITS.name }),
            checkText('categoryName', row.categoryName, { max: LIMITS.name }),
            checkText('categoryGroupName', row.categoryGroupName, { max: LIMITS.name }),
            ...tagNames.map((name) => checkText('tag', name, { max: LIMITS.name }))
        );
        if (problem) {
            warnings.push(`"${rowLabel}": skipped — ${problem}`);
            continue;
        }
        // Stored as UTC midnight of the day given, like every other transaction date.
        const parsedDate = new Date(row.date);
        const date = new Date(Date.UTC(parsedDate.getUTCFullYear(), parsedDate.getUTCMonth(), parsedDate.getUTCDate()));

        let payee = null;
        if (row.payeeName) {
            try {
                payee = await payeesDb.findOrCreateByName(row.payeeName, ownerId);
            } catch (err) {
                logger.error(`Import: failed to resolve payee "${row.payeeName}" for row "${rowLabel}": ${err.message}`);
                warnings.push(`"${rowLabel}": couldn't create/find payee "${row.payeeName}" — ${err.message}`);
            }
        }

        const tags = [];
        for (const name of tagNames) {
            try {
                tags.push(await tagsDb.findOrCreateByName(name, ownerId));
            } catch (err) {
                logger.error(`Import: failed to resolve tag "${name}" for row "${rowLabel}": ${err.message}`);
                warnings.push(`"${rowLabel}": couldn't create/find tag "${name}" — ${err.message}`);
            }
        }

        // No categoryId was picked (the CSV named a category that doesn't
        // exist yet) — create the group and category on the fly. Group and
        // category resolution are logged/reported SEPARATELY (rather than
        // one combined "couldn't resolve category" message) because a null
        // result with no thrown error could come from either step, and
        // which one it is changes where the actual bug lives.
        // A picked category must be one of this owner's; a foreign or malformed id is dropped (and the
        // category named in the file, if any, is looked up or created below instead).
        let categoryId = null;
        if (row.categoryId) {
            const owned = isObjectId(String(row.categoryId)) && await categoriesDb.findById(row.categoryId, ownerId);
            if (owned) {
                categoryId = owned._id;
            } else {
                warnings.push(`"${rowLabel}": the chosen category wasn't found, so it was left uncategorized`);
            }
        }
        if (!categoryId && row.categoryName) {
            const groupName = row.categoryGroupName || 'Imported';
            try {
                const group = await categoryGroupsDb.findOrCreateByName(groupName, ownerId);
                if (!group) {
                    logger.error(`Import: categoryGroupsDb.findOrCreateByName("${groupName}", ${ownerId}) returned falsy with no error, for row "${rowLabel}"`);
                    warnings.push(`"${rowLabel}": category group "${groupName}" didn't resolve (no error thrown — see server log)`);
                } else {
                    const category = await categoriesDb.findOrCreateByName(row.categoryName, group._id, ownerId);
                    if (!category) {
                        logger.error(`Import: categoriesDb.findOrCreateByName("${row.categoryName}", group=${group._id}, ${ownerId}) returned falsy with no error, for row "${rowLabel}"`);
                        warnings.push(`"${rowLabel}": category "${row.categoryName}" didn't resolve inside group "${groupName}" (id ${group._id}, no error thrown — see server log)`);
                    } else {
                        categoryId = category._id;
                    }
                }
            } catch (err) {
                logger.error(`Import: exception resolving category "${row.categoryName}" (group "${groupName}") for row "${rowLabel}": ${err.stack || err.message}`);
                warnings.push(`"${rowLabel}": couldn't create/find category "${row.categoryName}" — ${err.message}`);
            }
        }

        // A rule-suggested project rides along from the preview; only kept if
        // it is one of this owner's (the client could send anything).
        const projectId = row.projectId && isObjectId(String(row.projectId)) && await projectsDb.allOwnedBy([row.projectId], ownerId) ? row.projectId : null;

        try {
            await transactionsDb.create({
                owner: ownerId,
                account: accountId,
                date,
                payee: payee ? payee._id : null,
                amountCents: Number(row.amountCents),
                category: categoryId,
                project: projectId,
                cleared: 'cleared',
                tags: tags.filter(Boolean).map(t => t._id),
                notes: row.notes || '',
                importedId: row.importedId || null,
                sortOrder: sortOrder--
            });
            created++;
        } catch (err) {
            logger.error(`Import: failed to save row "${rowLabel}": ${err.stack || err.message}`);
            errors.push(`"${rowLabel}": not imported — ${friendlyError(err)}`);
        }
    }

    res.status(201).json({ created, duplicates: duplicateCount, warnings, errors });
}

module.exports = { preview, commit };
