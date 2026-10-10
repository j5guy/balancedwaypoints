const business = require('../services/reports/business');
const entitiesDb = require('../services/database/entities');

const GROUP_BYS = ['month', 'quarter', 'year'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// Shared query parsing: optional YYYY-MM-DD from/to (anything else is
// rejected rather than quietly turned into "no filter") and an optional
// `entity` that must be one of the caller's own. Writes the error response and
// returns null on failure.
async function scope(req, res) {
    const { from, to, entity } = req.query;
    if ((from && !DATE_RE.test(from)) || (to && !DATE_RE.test(to))) {
        res.status(400).json({ error: 'from and to must be YYYY-MM-DD dates' });
        return null;
    }
    if (entity) {
        const found = await entitiesDb.findById(entity, req.session.userId);
        if (!found) {
            res.status(404).json({ error: 'Unknown entity' });
            return null;
        }
    }
    return { ownerId: req.session.userId, entityId: entity || undefined, from: from || undefined, to: to || undefined };
}

async function profitLoss(req, res) {
    const s = await scope(req, res);
    if (!s) return;
    const groupBy = GROUP_BYS.includes(req.query.groupBy) ? req.query.groupBy : 'month';
    res.json(await business.profitAndLoss({ ...s, groupBy }));
}

async function byProject(req, res) {
    const s = await scope(req, res);
    if (!s) return;
    res.json({ rows: await business.byProject(s) });
}

async function taxSummary(req, res) {
    const s = await scope(req, res);
    if (!s) return;
    res.json({ rows: await business.taxSummary(s) });
}

async function transactionsCsv(req, res) {
    const s = await scope(req, res);
    if (!s) return;
    const csv = await business.transactionsCsv(s);
    res.set({
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="business-transactions.csv"'
    });
    res.send(csv);
}

module.exports = { profitLoss, byProject, taxSummary, transactionsCsv };
