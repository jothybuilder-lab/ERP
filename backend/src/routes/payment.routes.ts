import { Router } from 'express';
import { PaymentController } from '../controllers/payment.controller';
import { authenticate, requireAdmin } from '../middleware/auth';

const router = Router();

router.use(authenticate);
router.use(requireAdmin);

// Retrieve client payments: Strictly Admin
router.get('/', PaymentController.getPayments);

// Record payment voucher: Strictly Admin
router.post('/', PaymentController.createPayment);

// Reverse / Void payment voucher: Strictly Admin
router.delete('/:id', PaymentController.deletePayment);

export default router;
