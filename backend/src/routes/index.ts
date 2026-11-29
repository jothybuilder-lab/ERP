import { Router } from 'express';
import authRoutes from './auth.routes';
import projectRoutes from './project.routes';
import expenseRoutes from './expense.routes';
import materialRoutes from './material.routes';
import dashboardRoutes from './dashboard.routes';
import quotationRoutes from './quotation.routes';
import reportRoutes from './report.routes';
import labourRoutes from './labour.routes';
import paymentRoutes from './payment.routes';
import engineerRoutes from './engineer.routes';
import projectUpdateRoutes from './projectUpdate.routes';
import dailyUpdateRoutes from './dailyUpdate.routes';
import notificationRoutes from './notification.routes';
import submissionRoutes from './submission.routes';
import backupRoutes from './backup.routes';

const router = Router();

router.use('/auth', authRoutes);
router.use('/projects', projectRoutes);
router.use('/expenses', expenseRoutes);
router.use('/materials', materialRoutes);
router.use('/labour', labourRoutes);
router.use('/payments', paymentRoutes);
router.use('/dashboard', dashboardRoutes);
router.use('/quotations', quotationRoutes);
router.use('/reports', reportRoutes);
router.use('/engineers', engineerRoutes);
router.use('/project-updates', projectUpdateRoutes);
router.use('/daily-updates', dailyUpdateRoutes);
router.use('/notifications', notificationRoutes);
router.use('/submissions', submissionRoutes);
router.use('/backup', backupRoutes);

// Health check endpoint
router.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'Jothy Builder Construction ERP API',
    timestamp: new Date().toISOString(),
  });
});

export default router;
