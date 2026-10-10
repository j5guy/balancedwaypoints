// "Download my data": everything one person owns as a single readable JSON
// file — decrypted, with names instead of internal ids. Unlike a personal
// backup (services/backup/backupService.js), which can only be restored into
// this same installation, this is meant to be opened by a human or imported
// elsewhere. Reading goes through the same database layer the pages use, so the
// at-rest encryption is handled in one place.
const accountsDb = require('../database/accounts');
const accountGroupsDb = require('../database/accountGroups');
const categoryGroupsDb = require('../database/categoryGroups');
const categoriesDb = require('../database/categories');
const payeesDb = require('../database/payees');
const tagsDb = require('../database/tags');
const projectsDb = require('../database/projects');
const entitiesDb = require('../database/entities');
const customersDb = require('../database/customers');
const invoicesDb = require('../database/invoices');
const rulesDb = require('../database/rules');
const schedulesDb = require('../database/schedules');
const transactionsDb = require('../database/transactions');
const CategoryBudget = require('../../models/categoryBudget');

const iso = (d) => (d ? new Date(d).toISOString() : null);
const idOf = (ref) => (ref && ref._id ? String(ref._id) : ref ? String(ref) : null);
const nameOf = (ref) => (ref && ref.name !== undefined ? ref.name : null);

async function buildExport(user) {
    const owner = user._id;
    const [accounts, accountGroups, categoryGroups, categories, payees, tags, projects, entities, customers, invoices, rules, schedules, transactions, budgets] = await Promise.all([
        accountsDb.list(owner),
        accountGroupsDb.list(owner),
        categoryGroupsDb.list(owner),
        categoriesDb.list(owner, { includeArchived: true }),
        payeesDb.list(owner),
        tagsDb.list(owner),
        projectsDb.list(owner),
        entitiesDb.list(owner),
        customersDb.list(owner),
        invoicesDb.list(owner),
        rulesDb.list(owner),
        schedulesDb.list(owner),
        transactionsDb.list(owner, { sort: 'oldest' }),
        CategoryBudget.find({ owner }).exec()
    ]);

    const categoryName = new Map(categories.map((c) => [String(c._id), c.name]));
    const accountName = new Map(accounts.map((a) => [String(a._id), a.name]));
    const tagName = new Map(tags.map((t) => [String(t._id), t.name]));
    const entityName = new Map(entities.map((e) => [String(e._id), e.name]));

    return {
        app: 'balancedwaypoints',
        kind: 'personal-export',
        exportedAt: new Date().toISOString(),
        user: { email: user.email, displayName: user.displayName },
        amountsAre: 'integer cents; negative is money out',
        accountGroups: accountGroups.map((g) => ({ id: idOf(g), name: g.name })),
        accounts: accounts.map((a) => ({
            id: idOf(a), name: a.name, type: a.type, group: idOf(a.group), onBudget: a.onBudget, entity: entityName.get(idOf(a.entity)) || null,
            closed: a.closed, notes: a.notes, createdAt: iso(a.createdAt)
        })),
        categoryGroups: categoryGroups.map((g) => ({ id: idOf(g), name: g.name, isIncome: g.isIncome })),
        categories: categories.map((c) => ({ id: idOf(c), name: c.name, group: nameOf(c.group), archived: c.archived, taxLine: c.taxLine || '', taxLineRental: c.taxLineRental || '' })),
        projects: projects.map((p) => ({ id: idOf(p), name: p.name, archived: p.archived })),
        entities: entities.map((e) => ({ id: idOf(e), name: e.name, kind: e.kind, archived: e.archived })),
        customers: customers.map((c) => ({ id: idOf(c), name: c.name, email: c.email, phone: c.phone, address: c.address, notes: c.notes, archived: c.archived })),
        invoices: invoices.map((inv) => ({
            id: idOf(inv), number: inv.number, status: inv.status, customer: nameOf(inv.customer), entity: nameOf(inv.entity),
            issueDate: iso(inv.issueDate), dueDate: iso(inv.dueDate), sentAt: iso(inv.sentAt), notes: inv.notes,
            lines: inv.lines.map((l) => ({
                description: l.description, quantity: l.quantity, unitPriceCents: l.unitPriceCents,
                category: nameOf(l.category), project: nameOf(l.project)
            })),
            payments: inv.payments.map((p) => ({ date: iso(p.date), amountCents: p.amountCents, method: p.method, transaction: idOf(p.transaction) }))
        })),
        payees: payees.map((p) => ({ id: idOf(p), name: p.name, address: p.address, phone: p.phone, accountNumber: p.accountNumber })),
        tags: tags.map((t) => ({ id: idOf(t), name: t.name })),
        budgets: budgets.map((b) => ({ category: categoryName.get(String(b.category)) || idOf(b.category), month: b.month, assignedCents: b.assignedCents })),
        rules: rules.map((r) => r.toObject({ versionKey: false })),
        schedules: schedules.map((s) => ({
            id: idOf(s), account: nameOf(s.account), payee: nameOf(s.payee), category: nameOf(s.category),
            amountCents: s.amountCents, frequency: s.frequency, nextDate: iso(s.nextDate), active: s.active, notes: s.notes
        })),
        transactions: transactions.map((t) => ({
            id: idOf(t),
            date: iso(t.date),
            account: accountName.get(idOf(t.account)) || idOf(t.account),
            payee: nameOf(t.payee),
            category: nameOf(t.category),
            project: nameOf(t.project),
            amountCents: t.amountCents,
            cleared: t.cleared,
            tags: (t.tags || []).map((x) => tagName.get(idOf(x)) || idOf(x)),
            notes: t.notes,
            transferAccount: t.transferAccount ? (accountName.get(idOf(t.transferAccount)) || idOf(t.transferAccount)) : null,
            splits: (t.splits || []).map((s) => ({ category: categoryName.get(String(s.category)) || idOf(s.category), project: nameOf(s.project), amountCents: s.amountCents, notes: s.notes }))
        }))
    };
}

module.exports = { buildExport };
