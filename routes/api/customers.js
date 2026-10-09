const express = require('express');
const router = express.Router();
const customersController = require('../../controllers/customersController');
const { requireApiAuth } = require('../../middleware/auth');
const { requireApiBusiness } = require('../../middleware/business');

router.use(requireApiAuth);
router.use(requireApiBusiness);

router.get('/', customersController.list);
router.post('/', customersController.create);
router.put('/:id', customersController.update);
router.delete('/:id', customersController.remove);

module.exports = router;
