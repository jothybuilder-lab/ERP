import { Router } from 'express';
import { ExpenseController } from '../controllers/expense.controller';
import { authenticate, requireAdmin, requireSiteEngineerOrAdmin } from '../middleware/auth';

const router = Router();

// List expenses (supports filtering by projectId, status, frequency=DAILY|WEEKLY, paymentStatus)
router.get('/', authenticate, ExpenseController.getExpenses);

// Submit expense (Site Engineer or Admin) with duplicate prevention
router.post('/', authenticate, requireSiteEngineerOrAdmin, ExpenseController.submitExpense);

// Get full change history of an expense
router.get('/:expenseId/history', authenticate, ExpenseController.getExpenseHistory);

// Delete expense (Site Engineer pre-approval only; Admin pre- or post-approval)
router.delete('/:expenseId', authenticate, ExpenseController.deleteExpense);

// Edit expense (Site Engineer pre-approval; Admin pre- or post-approval)
router.put('/:expenseId', authenticate, ExpenseController.updateExpense);

// Approve expense: Strictly Admin (separate from payment)
router.post('/:expenseId/approve', authenticate, requireAdmin, ExpenseController.approveExpense);
router.patch('/:expenseId/approve', authenticate, requireAdmin, ExpenseController.approveExpense);

// Reject expense: Strictly Admin
router.post('/:expenseId/reject', authenticate, requireAdmin, ExpenseController.rejectExpense);
router.patch('/:expenseId/reject', authenticate, requireAdmin, ExpenseController.rejectExpense);

// Status route: Strictly Admin (handles both APPROVED and REJECTED via PATCH or POST)
router.patch('/:expenseId/status', authenticate, requireAdmin, ExpenseController.updateExpenseStatus);
router.post('/:expenseId/status', authenticate, requireAdmin, ExpenseController.updateExpenseStatus);

// Payment confirmation / verification: Strictly Admin (separate from approval)
router.post('/:expenseId/verify-payment', authenticate, requireAdmin, ExpenseController.verifyPayment);
router.post('/:expenseId/payment', authenticate, requireAdmin, ExpenseController.verifyPayment);
router.patch('/:expenseId/payment', authenticate, requireAdmin, ExpenseController.verifyPayment);

export default router;
