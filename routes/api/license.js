const express = require('express');
const router = express.Router();
const licenseController = require('../../controllers/licenseController');

router.post('/trial', licenseController.startTrial);
router.post('/activate', licenseController.activate);

module.exports = router;
