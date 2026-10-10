const express = require('express');
const router = express.Router();
const licenseController = require('../../controllers/licenseController');
const { requireApiAdmin } = require('../../middleware/auth');

router.post('/trial', licenseController.startTrial);
router.post('/activate', licenseController.activate);
router.post('/refresh', requireApiAdmin, licenseController.refresh);

module.exports = router;
