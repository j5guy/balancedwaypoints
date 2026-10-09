const express = require('express');
const router = express.Router();
const entitiesController = require('../../controllers/entitiesController');
const { requireApiAuth } = require('../../middleware/auth');
const { requireApiBusiness } = require('../../middleware/business');

router.use(requireApiAuth);
router.use(requireApiBusiness);

router.get('/', entitiesController.list);
router.post('/', entitiesController.create);
router.put('/:id', entitiesController.update);
router.delete('/:id', entitiesController.remove);

module.exports = router;
