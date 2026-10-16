const express = require('express');
const router = express.Router();
const help = require('../controllers/helpController');
const { doubleCsrfProtection } = require('../middleware/csrf');

router.get('/', help.show);
router.post('/', doubleCsrfProtection, help.submit);

module.exports = router;
