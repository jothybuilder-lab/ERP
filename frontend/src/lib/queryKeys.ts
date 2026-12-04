/**
 * Strongly-Typed Hierarchical Query Keys for Jothy Builder ERP
 * Enables targeted, granular cache invalidation on operations (create, approve, delete, update).
 */
export const queryKeys = {
  // 1. Dashboard Overview & KPIs
  dashboard: {
    all: ['dashboard'] as const,
    overview: () => ['dashboard', 'overview'] as const,
  },

  // 2. Construction Projects & Individual Workspaces
  projects: {
    all: ['projects'] as const,
    list: (filters?: Record<string, any>) => ['projects', 'list', filters || {}] as const,
    detail: (projectId: string) => ['projects', 'detail', projectId] as const,
    workspaceTab: (projectId: string, tab: string) => ['projects', 'workspace', projectId, tab] as const,
    // One Extra Work Package workspace (details, figures, quotation documents, history)
    workPackage: (projectId: string, workPackageId: string) => ['projects', 'work-package', projectId, workPackageId] as const,
  },

  // 3. Financial Analytics & Overview
  financial: {
    all: ['financial'] as const,
    overview: () => ['financial', 'overview'] as const,
  },

  // 4. Daily & Weekly Field Expenses
  expenses: {
    all: ['expenses'] as const,
    list: (filters?: Record<string, any>) => ['expenses', 'list', filters || {}] as const,
    detail: (expenseId: string) => ['expenses', 'detail', expenseId] as const,
    byProject: (projectId: string) => ['expenses', 'list', { projectId }] as const,
    pending: () => ['expenses', 'list', { status: 'PENDING' }] as const,
  },

  // 5. Materials & Deliveries
  materials: {
    all: ['materials'] as const,
    list: (filters?: Record<string, any>) => ['materials', 'list', filters || {}] as const,
    detail: (materialId: string) => ['materials', 'detail', materialId] as const,
    byProject: (projectId: string) => ['materials', 'list', { projectId }] as const,
    pending: () => ['materials', 'list', { verificationStatus: 'PENDING' }] as const,
    analytics: (projectId?: string) => ['materials', 'analytics', projectId || 'ALL'] as const,
  },

  // 6. Labour & Attendance Logs
  labour: {
    all: ['labour'] as const,
    byProject: (projectId?: string, workPackageId?: string) => ['labour', 'list', projectId || 'ALL', workPackageId || 'ANY'] as const,
  },

  // 7. Client Milestone Payments
  payments: {
    all: ['payments'] as const,
    byProject: (projectId?: string, workPackageId?: string) => ['payments', 'list', projectId || 'ALL', workPackageId || 'ANY'] as const,
  },

  // 8. Work Package & Contract Quotations
  quotations: {
    all: ['quotations'] as const,
    byProject: (projectId?: string) => ['quotations', 'list', projectId || 'ALL'] as const,
  },

  // 9. Daily Site Updates & Progress Logs
  updates: {
    all: ['project-updates'] as const,
    byProject: (projectId?: string, workPackageId?: string) => ['project-updates', 'list', projectId || 'ALL', workPackageId || 'ANY'] as const,
  },

  // 10. Site Engineers Directory
  engineers: {
    all: ['engineers'] as const,
  },

  // 11. Field Engineer Submissions Log
  submissions: {
    all: ['submissions'] as const,
    my: (filters?: Record<string, any>) => ['submissions', 'my', filters || {}] as const,
  },
};
