const express = require('express');
const router = express.Router();
const help = require('../controllers/helpController');
const comment = require('../controllers/commentController');
const { doubleCsrfProtection } = require('../middleware/csrf');

router.get('/', help.show);
router.post('/', doubleCsrfProtection, help.limit, help.submit);
router.get('/comment', comment.show);
router.post('/comment', doubleCsrfProtection, comment.limit, comment.submit);

module.exports = router;
