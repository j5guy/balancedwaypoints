const express = require('express');
const router = express.Router();
const controller = require('../../controllers/planController');
const { requireApiAuth } = require('../../middleware/auth');

router.use(requireApiAuth);

router.get('/', controller.list);
router.get('/suggestions', controller.listSuggestions);
router.post('/import', controller.importSuggestions);
router.post('/dismiss', controller.dismissSuggestions);
router.post('/', controller.create);
router.put('/:id', controller.update);
router.delete('/:id', controller.remove);

module.exports = router;
