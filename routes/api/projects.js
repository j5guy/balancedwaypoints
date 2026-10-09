const express = require('express');
const router = express.Router();
const projectsController = require('../../controllers/projectsController');
const { requireApiAuth } = require('../../middleware/auth');
const { requireApiBusiness } = require('../../middleware/business');

router.use(requireApiAuth);
router.use(requireApiBusiness);

router.get('/', projectsController.list);
router.post('/', projectsController.create);
router.put('/:id', projectsController.update);
router.delete('/:id', projectsController.remove);

module.exports = router;
