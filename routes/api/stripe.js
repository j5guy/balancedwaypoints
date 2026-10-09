const express = require('express');
const router = express.Router();
const stripeController = require('../../controllers/stripeController');
const { requireApiAuth } = require('../../middleware/auth');
const { requireApiBusiness } = require('../../middleware/business');

router.use(requireApiAuth);
router.use(requireApiBusiness);

router.get('/', stripeController.list);
router.post('/', stripeController.create);
router.put('/:id', stripeController.update);
router.post('/:id/sync', stripeController.sync);
router.delete('/:id', stripeController.remove);

module.exports = router;
