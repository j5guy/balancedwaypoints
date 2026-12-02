const express = require('express');
const router = express.Router();
const controller = require('../../controllers/planController');
const { requireApiAuth } = require('../../middleware/auth');

router.use(requireApiAuth);

// Plans (tabs) and all their lines.
router.get('/', controller.list);
router.post('/plans', controller.createPlan);
router.put('/plans/:id', controller.renamePlan);
router.delete('/plans/:id', controller.deletePlan);

router.get('/suggestions', controller.listSuggestions);
router.get('/export.csv', controller.exportCsv);
router.post('/import', controller.importSuggestions);
router.post('/dismiss', controller.dismissSuggestions);

// Lines.
router.post('/', controller.create);
router.put('/:id', controller.update);
router.delete('/:id', controller.remove);

module.exports = router;
