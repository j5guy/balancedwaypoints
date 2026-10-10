const express = require('express');
const router = express.Router();
const reports = require('../../controllers/businessReportsController');
const { requireApiAuth } = require('../../middleware/auth');
const { requireApiBusiness } = require('../../middleware/business');

// Business mode only (licensed add-on + this person's own switch) — and
// session-only: unlike the personal reports these don't accept an API key.
router.use(requireApiAuth);
router.use(requireApiBusiness);

router.get('/reports/profit-loss', reports.profitLoss);
router.get('/reports/by-project', reports.byProject);
router.get('/reports/tax-summary', reports.taxSummary);
router.get('/reports/transactions.csv', reports.transactionsCsv);

module.exports = router;
