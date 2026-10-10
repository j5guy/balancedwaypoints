const accountsDb = require('../database/accounts');
const categoryGroupsDb = require('../database/categoryGroups');
const transactionsDb = require('../database/transactions');
const entitiesDb = require('../database/entities');

// Business-mode reports (see services/licensing/addons.js). Everything here
// works from the same flattened "lines": one per transaction, or one per split
// line of a split transaction, limited to accounts assigned to an entity and
// excluding transfers (money moving between your own accounts is neither
// income nor an expense).

const UNMAPPED_TAX_LINE = 'No tax line';

// A bare YYYY-MM-DD `to` means "through the end of that day" — some rows (bank
// synced ones) carry a time of day and would otherwise fall off the last day.
function endOfDay(to) {
    return /^\d{4}-\d{2}-\d{2}$/.test(String(to || '')) ? `${to}T23:59:59.999Z` : to;
}

// `entityId` limits the lines to one entity's accounts (models/entity.js); left
// out, every account assigned to any entity is included. Each category's tax
// line comes from the column matching the entity's kind.
async function businessLines({ ownerId, entityId, from, to }) {
    const [accounts, groups, entities, transactions] = await Promise.all([
        accountsDb.list(ownerId),
        categoryGroupsDb.list(ownerId),
        entitiesDb.list(ownerId),
        transactionsDb.list(ownerId, { from: from || undefined, to: to ? endOfDay(to) : undefined, sort: 'oldest' })
    ]);

    const entityKind = new Map(entities.map((e) => [String(e._id), e.kind]));
    const businessAccounts = new Map(
        accounts
            .filter((a) => a.entity && (entityId ? String(a.entity) === String(entityId) : true))
            .map((a) => [String(a._id), a])
    );
    const incomeGroupIds = new Set(groups.filter((g) => g.isIncome).map((g) => String(g._id)));

    function taxLineFor(category, account) {
        return (entityKind.get(String(account.entity)) === 'rental' ? category.taxLineRental : category.taxLine) || '';
    }

    function lineFor(t, { category, project, amountCents, notes }) {
        const groupId = category && category.group ? String(category.group._id || category.group) : null;
        let kind;
        if (groupId && incomeGroupIds.has(groupId)) kind = 'income';
        else if (category) kind = 'expense';
        else kind = amountCents > 0 ? 'income' : 'expense'; // uncategorized: fall back on direction
        return {
            date: t.date,
            account: businessAccounts.get(String(t.account)).name,
            payee: t.payee ? t.payee.name : '',
            category: category ? { id: String(category._id), name: category.name, taxLine: taxLineFor(category, businessAccounts.get(String(t.account))) } : null,
            project: project && project._id ? { id: String(project._id), name: project.name } : null,
            amountCents,
            kind,
            notes: notes || '',
            cleared: t.cleared
        };
    }

    const lines = [];
    for (const t of transactions) {
        if (!businessAccounts.has(String(t.account))) continue;
        if (t.transferId || t.transferAccount) continue;
        if (t.splits && t.splits.length) {
            for (const s of t.splits) {
                lines.push(lineFor(t, {
                    category: s.category && s.category._id ? s.category : null,
                    project: s.project,
                    amountCents: s.amountCents,
                    notes: [t.notes, s.notes].filter(Boolean).join(' / ')
                }));
            }
        } else {
            lines.push(lineFor(t, { category: t.category, project: t.project, amountCents: t.amountCents, notes: t.notes }));
        }
    }
    return lines;
}

function periodKey(date, groupBy) {
    const d = new Date(date);
    const year = d.getUTCFullYear();
    const month = d.getUTCMonth();
    if (groupBy === 'year') return String(year);
    if (groupBy === 'quarter') return `${year}-Q${Math.floor(month / 3) + 1}`;
    return `${year}-${String(month + 1).padStart(2, '0')}`;
}

// Income and expense per period, plus per-category rows so the page can show
// where each period's money came from / went. Amounts keep their stored sign
// (expenses negative); a refund on an expense category nets against it.
async function profitAndLoss({ ownerId, entityId, from, to, groupBy }) {
    const lines = await businessLines({ ownerId, entityId, from, to });
    const periods = new Map();
    const categories = new Map();

    for (const line of lines) {
        const period = periodKey(line.date, groupBy);
        const p = periods.get(period) || { period, incomeCents: 0, expenseCents: 0 };
        if (line.kind === 'income') p.incomeCents += line.amountCents;
        else p.expenseCents += line.amountCents;
        periods.set(period, p);

        const name = line.category ? line.category.name : 'Uncategorized';
        const key = `${line.kind}|${name}`;
        const c = categories.get(key) || { kind: line.kind, category: name, totalCents: 0, byPeriod: {} };
        c.totalCents += line.amountCents;
        c.byPeriod[period] = (c.byPeriod[period] || 0) + line.amountCents;
        categories.set(key, c);
    }

    const periodRows = [...periods.values()]
        .sort((a, b) => a.period.localeCompare(b.period))
        .map((p) => ({ ...p, netCents: p.incomeCents + p.expenseCents }));
    return {
        periods: periodRows,
        categories: [...categories.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.category.localeCompare(b.category)),
        totals: periodRows.reduce(
            (t, p) => ({ incomeCents: t.incomeCents + p.incomeCents, expenseCents: t.expenseCents + p.expenseCents, netCents: t.netCents + p.netCents }),
            { incomeCents: 0, expenseCents: 0, netCents: 0 }
        )
    };
}

// Income, expense and net per project; lines with no project are grouped
// under a null project so the totals still add up to the P&L.
async function byProject({ ownerId, entityId, from, to }) {
    const lines = await businessLines({ ownerId, entityId, from, to });
    const projects = new Map();
    for (const line of lines) {
        const key = line.project ? line.project.id : 'none';
        const p = projects.get(key) || { project: line.project, incomeCents: 0, expenseCents: 0 };
        if (line.kind === 'income') p.incomeCents += line.amountCents;
        else p.expenseCents += line.amountCents;
        projects.set(key, p);
    }
    return [...projects.values()]
        .map((p) => ({ ...p, netCents: p.incomeCents + p.expenseCents }))
        .sort((a, b) => (a.project ? a.project.name : '￿').localeCompare(b.project ? b.project.name : '￿'));
}

// Totals per tax line, with the categories that roll up into each. Cash-basis
// (by transaction date) and a convenience for filling in a return or handing
// to an accountant, not tax advice.
async function taxSummary({ ownerId, entityId, from, to }) {
    const lines = await businessLines({ ownerId, entityId, from, to });
    const taxLines = new Map();
    for (const line of lines) {
        const label = (line.category && line.category.taxLine) || UNMAPPED_TAX_LINE;
        const t = taxLines.get(label) || { taxLine: label, totalCents: 0, categories: new Map() };
        t.totalCents += line.amountCents;
        const name = line.category ? line.category.name : 'Uncategorized';
        t.categories.set(name, (t.categories.get(name) || 0) + line.amountCents);
        taxLines.set(label, t);
    }
    return [...taxLines.values()]
        .map((t) => ({
            taxLine: t.taxLine,
            totalCents: t.totalCents,
            categories: [...t.categories.entries()].map(([category, totalCents]) => ({ category, totalCents })).sort((a, b) => a.category.localeCompare(b.category))
        }))
        .sort((a, b) => {
            if (a.taxLine === UNMAPPED_TAX_LINE) return 1;
            if (b.taxLine === UNMAPPED_TAX_LINE) return -1;
            return a.taxLine.localeCompare(b.taxLine);
        });
}

// Spreadsheet programs run a leading = + - @ as a formula; neutralize that for
// text columns (payee/notes come from imported bank data).
function csvText(value) {
    let s = String(value == null ? '' : value);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// One row per line (so a split bill is several rows), dollars as decimals.
async function transactionsCsv({ ownerId, entityId, from, to }) {
    const lines = await businessLines({ ownerId, entityId, from, to });
    const header = ['Date', 'Account', 'Payee', 'Type', 'Category', 'Tax line', 'Project', 'Amount', 'Cleared', 'Notes'];
    const rows = lines.map((l) => [
        new Date(l.date).toISOString().slice(0, 10),
        csvText(l.account),
        csvText(l.payee),
        l.kind,
        csvText(l.category ? l.category.name : ''),
        csvText(l.category ? l.category.taxLine : ''),
        csvText(l.project ? l.project.name : ''),
        (l.amountCents / 100).toFixed(2),
        l.cleared,
        csvText(l.notes)
    ].join(','));
    return [header.join(','), ...rows].join('\r\n') + '\r\n';
}

module.exports = { profitAndLoss, byProject, taxSummary, transactionsCsv, UNMAPPED_TAX_LINE };
