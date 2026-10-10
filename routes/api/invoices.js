const express = require('express');
const router = express.Router();
const invoicesController = require('../../controllers/invoicesController');
const { requireApiAuth } = require('../../middleware/auth');
const { requireApiBusiness } = require('../../middleware/business');

router.use(requireApiAuth);
router.use(requireApiBusiness);

router.get('/', invoicesController.list);
router.get('/next-number', invoicesController.nextNumber);
router.post('/', invoicesController.create);
router.get('/:id', invoicesController.get);
router.put('/:id', invoicesController.update);
router.delete('/:id', invoicesController.remove);
router.post('/:id/send', invoicesController.send);
router.post('/:id/void', invoicesController.voidInvoice);
router.post('/:id/duplicate', invoicesController.duplicate);
router.get('/:id/payment-candidates', invoicesController.paymentCandidates);
router.post('/:id/payments', invoicesController.addPayment);
router.delete('/:id/payments/:paymentId', invoicesController.removePayment);

module.exports = router;
