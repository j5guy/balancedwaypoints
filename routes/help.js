const express = require('express');
const router = express.Router();
const help = require('../controllers/helpController');

router.get('/', help.show);
router.post('/', help.submit);

module.exports = router;
