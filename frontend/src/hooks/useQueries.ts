import { useQuery, useQueryClient } from '@tanstack/react-query';
import { queryClient } from '../lib/queryClient';
import { queryKeys } from '../lib/queryKeys';
import { apiFetch } from '../utils/apiClient';

/**
 * Hook to retrieve Consolidated Dashboard Overview & KPIs
 */
export function useDashboardOverviewQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.dashboard.overview(),
    queryFn: async () => {
      const res = await apiFetch<any>('/api/dashboard/overview');
      if (!res.success) throw new Error(res.message || 'Failed to load dashboard overview');
      return res.data;
    },
    enabled,
    staleTime: 5 * 60 * 1000,
  });
}

/**
 * Hook to retrieve Construction Projects List
 */
export function useProjectsQuery(filters?: Record<string, any>, enabled: boolean | { enabled?: boolean } = true) {
  const isEnabled = typeof enabled === 'object' ? Boolean(enabled.enabled) : Boolean(enabled);
  return useQuery<any[]>({
    queryKey: queryKeys.projects.list(filters),
    queryFn: async () => {
      const params = new URLSearchParams();
      if (filters) {
        Object.entries(filters).forEach(([k, v]) => {
          if (v !== undefined && v !== null && v !== 'ALL') params.set(k, String(v));
        });
      }
      const queryStr = params.toString() ? `?${params.toString()}` : '';
      const res = await apiFetch<any>(`/api/projects${queryStr}`);
      if (!res.success) throw new Error(res.message || 'Failed to load projects');
      const list = Array.isArray(res.data) ? res.data : res.data?.projects || [];
      return list;
    },
    enabled: isEnabled,
    staleTime: 5 * 60 * 1000,
  });
}

/**
 * Hook to retrieve Single Project Detailed Record
 */
export function useProjectDetailQuery(projectId?: string, enabled: boolean | { enabled?: boolean } = true) {
  const isEnabled = typeof enabled === 'object' ? Boolean(enabled.enabled) : Boolean(enabled);
  return useQuery<any>({
    queryKey: queryKeys.projects.detail(projectId || ''),
    queryFn: async () => {
      if (!projectId) return null;
      const res = await apiFetch<any>(`/api/projects/${projectId}`);
      if (!res.success) throw new Error(res.message || 'Failed to load project details');
      return res.data;
    },
    enabled: Boolean(projectId) && isEnabled,
    staleTime: 5 * 60 * 1000,
  });
}

/**
 * One Extra Work Package workspace (Admin): figures, monthly trend, quotation documents and
 * quotation / budget history. Scoped server-side to the package of this project.
 */
export function useWorkPackageDetailQuery(projectId?: string, workPackageId?: string | null, enabled = true) {
  return useQuery<any>({
    queryKey: queryKeys.projects.workPackage(projectId || '', workPackageId || ''),
    queryFn: async () => {
      const res = await apiFetch<any>(`/api/projects/${projectId}/work-packages/${workPackageId}`);
      if (!res.success) throw new Error(res.message || 'Failed to load the Extra Work Package');
      return res.data;
    },
    enabled: Boolean(projectId && workPackageId) && enabled,
    staleTime: 60 * 1000,
  });
}

/**
 * Hook to retrieve Expenses List with optional filters (status, projectId, frequency)
 */
export function useExpensesQuery(filters?: Record<string, any>, enabled: boolean | { enabled?: boolean } = true) {
  const isEnabled = typeof enabled === 'object' ? Boolean(enabled.enabled) : Boolean(enabled);
  return useQuery<{ expenses: any[]; indicators: Record<string, any> }>({
    queryKey: queryKeys.expenses.list(filters),
    queryFn: async () => {
      const params = new URLSearchParams();
      if (filters) {
        Object.entries(filters).forEach(([k, v]) => {
          if (v !== undefined && v !== null && v !== 'ALL') params.set(k, String(v));
        });
      }
      const queryStr = params.toString() ? `?${params.toString()}` : '';
      const res = await apiFetch<any>(`/api/expenses${queryStr}`);
      if (!res.success) throw new Error(res.message || 'Failed to load expenses');
      const list = Array.isArray(res.data) ? res.data : res.data?.expenses || [];
      return {
        expenses: list,
        indicators: res.indicators || res.data?.indicators || {},
      };
    },
    enabled: isEnabled,
    staleTime: 5 * 60 * 1000,
  });
}

/**
 * Hook to retrieve Materials Delivered Log with optional filters
 */
export function useMaterialsQuery(filters?: Record<string, any>, enabled: boolean | { enabled?: boolean } = true) {
  const isEnabled = typeof enabled === 'object' ? Boolean(enabled.enabled) : Boolean(enabled);
  return useQuery<any[]>({
    queryKey: queryKeys.materials.list(filters),
    queryFn: async () => {
      const params = new URLSearchParams();
      if (filters) {
        Object.entries(filters).forEach(([k, v]) => {
          if (v !== undefined && v !== null && v !== 'ALL') params.set(k, String(v));
        });
      }
      const queryStr = params.toString() ? `?${params.toString()}` : '';
      const res = await apiFetch<any>(`/api/materials${queryStr}`);
      if (!res.success) throw new Error(res.message || 'Failed to load materials');
      const list = Array.isArray(res.data) ? res.data : res.data?.materials || [];
      return list;
    },
    enabled: isEnabled,
    staleTime: 5 * 60 * 1000,
  });
}

/**
 * Hook to retrieve Labour Attendance Records
 */
/** Builds `?projectId=…&workPackageId=…` (workspace: 'MAIN' or a package id; omitted = all workspaces). */
function projectScopeQuery(projectId?: string, workPackageId?: string): string {
  const params = new URLSearchParams();
  if (projectId && projectId !== 'ALL') params.set('projectId', projectId);
  if (workPackageId) params.set('workPackageId', workPackageId);
  const q = params.toString();
  return q ? `?${q}` : '';
}

export function useLabourQuery(projectId?: string, enabled: boolean | { enabled?: boolean } = true, workPackageId?: string) {
  const isEnabled = typeof enabled === 'object' ? Boolean(enabled.enabled) : Boolean(enabled);
  return useQuery<any[]>({
    queryKey: queryKeys.labour.byProject(projectId, workPackageId),
    queryFn: async () => {
      const queryStr = projectScopeQuery(projectId, workPackageId);
      const res = await apiFetch<any>(`/api/labour${queryStr}`);
      if (!res.success) throw new Error(res.message || 'Failed to load labour records');
      const list = Array.isArray(res.data) ? res.data : res.data?.records || [];
      return list;
    },
    enabled: isEnabled,
    staleTime: 5 * 60 * 1000,
  });
}

/**
 * Hook to retrieve Client Milestone Payments
 */
export function usePaymentsQuery(projectId?: string, enabled: boolean | { enabled?: boolean } = true, workPackageId?: string) {
  const isEnabled = typeof enabled === 'object' ? Boolean(enabled.enabled) : Boolean(enabled);
  return useQuery<any[]>({
    queryKey: queryKeys.payments.byProject(projectId, workPackageId),
    queryFn: async () => {
      const queryStr = projectScopeQuery(projectId, workPackageId);
      const res = await apiFetch<any>(`/api/payments${queryStr}`);
      if (!res.success) throw new Error(res.message || 'Failed to load payments');
      const list = Array.isArray(res.data) ? res.data : res.data?.payments || [];
      return list;
    },
    enabled: isEnabled,
    staleTime: 5 * 60 * 1000,
  });
}

/**
 * Hook to retrieve Site Engineers Directory
 */
export function useEngineersQuery(enabled: boolean | { enabled?: boolean } = true) {
  const isEnabled = typeof enabled === 'object' ? Boolean(enabled.enabled) : Boolean(enabled);
  return useQuery<any[]>({
    queryKey: queryKeys.engineers.all,
    queryFn: async () => {
      const res = await apiFetch<any>('/api/engineers');
      if (!res.success) throw new Error(res.message || 'Failed to load engineers');
      const list = Array.isArray(res.data) ? res.data : res.data?.engineers || [];
      return list;
    },
    enabled: isEnabled,
    staleTime: 10 * 60 * 1000,
  });
}

/**
 * Hook to retrieve Daily Progress Updates for a project
 */
export function useProjectUpdatesQuery(projectId?: string, enabled: boolean | { enabled?: boolean } = true, workPackageId?: string) {
  const isEnabled = typeof enabled === 'object' ? Boolean(enabled.enabled) : Boolean(enabled);
  return useQuery<any[]>({
    queryKey: queryKeys.updates.byProject(projectId, workPackageId),
    queryFn: async () => {
      if (!projectId) return [];
      const res = await apiFetch<any>(`/api/project-updates/${projectId}${workPackageId ? `?workPackageId=${encodeURIComponent(workPackageId)}` : ''}`);
      if (!res.success) throw new Error(res.message || 'Failed to load progress updates');
      const list = Array.isArray(res.data) ? res.data : res.data?.updates || [];
      return list;
    },
    enabled: Boolean(projectId) && isEnabled,
    staleTime: 5 * 60 * 1000,
  });
}

/**
 * Hook to retrieve Quotations for a project
 */
export function useQuotationsQuery(projectId?: string, enabled: boolean | { enabled?: boolean } = true) {
  const isEnabled = typeof enabled === 'object' ? Boolean(enabled.enabled) : Boolean(enabled);
  return useQuery<any[]>({
    queryKey: queryKeys.quotations.byProject(projectId),
    queryFn: async () => {
      const queryStr = projectId && projectId !== 'ALL' ? `?projectId=${projectId}` : '';
      const res = await apiFetch<any>(`/api/quotations${queryStr}`);
      if (!res.success) throw new Error(res.message || 'Failed to load quotations');
      const list = Array.isArray(res.data) ? res.data : res.data?.quotations || [];
      return list;
    },
    enabled: isEnabled,
    staleTime: 5 * 60 * 1000,
  });
}

/**
 * Hook to retrieve Site Engineer's My Submissions audit log
 */
export function useMySubmissionsQuery(filters?: Record<string, any>, enabled: boolean | { enabled?: boolean } = true) {
  const isEnabled = typeof enabled === 'object' ? Boolean(enabled.enabled) : Boolean(enabled);
  return useQuery<{ submissions: any[]; stats: any }>({
    queryKey: queryKeys.submissions.my(filters),
    queryFn: async () => {
      const params = new URLSearchParams();
      if (filters) {
        Object.entries(filters).forEach(([k, v]) => {
          if (v !== undefined && v !== null && v !== 'ALL' && v !== '') {
            params.set(k, String(v));
          }
        });
      }
      const queryStr = params.toString() ? `?${params.toString()}` : '';
      const res = await apiFetch<any>(`/api/submissions/my${queryStr}`);
      if (!res.success) throw new Error(res.message || 'Failed to load my submissions');
      return {
        submissions: res.data?.submissions || [],
        stats: res.data?.stats || { total: 0, pending: 0, approved: 0, rejected: 0 },
      };
    },
    enabled: isEnabled,
    staleTime: 5 * 60 * 1000,
  });
}

/**
 * Granular Cache Invalidation Utilities
 * Called after mutations to refresh only the affected data without full reload.
 */
// Every financial mutation can change: dashboards, project list/detail (incl. Extra Packages),
// the admin submissions console and the engineer's My Submissions. `projects.all` is a prefix of
// `projects.detail(id)`, so a single invalidation refreshes both list and every workspace.
const financialSurfaces = () => [
  queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all }),
  queryClient.invalidateQueries({ queryKey: queryKeys.financial.all }),
  queryClient.invalidateQueries({ queryKey: queryKeys.projects.all }),
  queryClient.invalidateQueries({ queryKey: ['daily-updates'] }),
];

export const invalidateCache = {
  // When an expense is created, edited, approved, rejected, or deleted
  afterExpenseChange: async (_projectId?: string) => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.expenses.all }),
      queryClient.invalidateQueries({ queryKey: queryKeys.submissions.all }),
      ...financialSurfaces(),
    ]);
  },

  // When a material delivery is recorded, verified, rejected, or deleted
  afterMaterialChange: async (_projectId?: string) => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.materials.all }),
      queryClient.invalidateQueries({ queryKey: queryKeys.submissions.all }),
      ...financialSurfaces(),
    ]);
  },

  // When labour attendance is logged, approved, disbursed, rejected or deleted
  afterLabourChange: async (_projectId?: string) => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.labour.all }),
      queryClient.invalidateQueries({ queryKey: queryKeys.submissions.all }),
      ...financialSurfaces(),
    ]);
  },

  // When a client payment is recorded or deleted
  afterPaymentChange: async (_projectId?: string) => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.payments.all }),
      ...financialSurfaces(),
    ]);
  },

  // When a project is created, its status/budget changes, or a quotation / Extra Package changes
  afterProjectChange: async (_projectId?: string) => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.quotations.all }),
      ...financialSurfaces(),
    ]);
  },

  // When a progress update is submitted
  afterUpdateChange: async (projectId?: string) => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.updates.all }),
      queryClient.invalidateQueries({ queryKey: queryKeys.submissions.all }),
    ]);
  },

  // When site engineers are registered or modified
  afterEngineerChange: async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.engineers.all }),
      queryClient.invalidateQueries({ queryKey: queryKeys.projects.all }),
    ]);
  },
};

/**
 * Pre-warm and populate the cache during first authentication
 * so all tabs render instantly upon navigation.
 */
export async function prefetchEssentialData(role: 'ADMIN' | 'SITE_ENGINEER'): Promise<void> {
  try {
    if (role === 'ADMIN') {
      await Promise.allSettled([
        queryClient.prefetchQuery({
          queryKey: queryKeys.projects.list(),
          queryFn: async () => {
            const res = await apiFetch<any>('/api/projects');
            return Array.isArray(res.data) ? res.data : res.data?.projects || [];
          },
          staleTime: 5 * 60 * 1000,
        }),
        queryClient.prefetchQuery({
          queryKey: queryKeys.dashboard.overview(),
          queryFn: async () => {
            const res = await apiFetch<any>('/api/dashboard/overview');
            return res.data;
          },
          staleTime: 5 * 60 * 1000,
        }),
        queryClient.prefetchQuery({
          queryKey: queryKeys.expenses.list(),
          queryFn: async () => {
            const res = await apiFetch<any>('/api/expenses');
            const list = Array.isArray(res.data) ? res.data : res.data?.expenses || [];
            return { expenses: list, indicators: res.indicators || res.data?.indicators || {} };
          },
          staleTime: 5 * 60 * 1000,
        }),
        queryClient.prefetchQuery({
          queryKey: queryKeys.materials.list(),
          queryFn: async () => {
            const res = await apiFetch<any>('/api/materials');
            return Array.isArray(res.data) ? res.data : res.data?.materials || [];
          },
          staleTime: 5 * 60 * 1000,
        }),
        queryClient.prefetchQuery({
          queryKey: queryKeys.labour.byProject('ALL'),
          queryFn: async () => {
            const res = await apiFetch<any>('/api/labour');
            return Array.isArray(res.data) ? res.data : res.data?.records || [];
          },
          staleTime: 5 * 60 * 1000,
        }),
        queryClient.prefetchQuery({
          queryKey: queryKeys.engineers.all,
          queryFn: async () => {
            const res = await apiFetch<any>('/api/engineers');
            return Array.isArray(res.data) ? res.data : res.data?.engineers || [];
          },
          staleTime: 10 * 60 * 1000,
        }),
        queryClient.prefetchQuery({
          queryKey: queryKeys.payments.byProject('ALL'),
          queryFn: async () => {
            const res = await apiFetch<any>('/api/payments');
            return Array.isArray(res.data) ? res.data : res.data?.payments || [];
          },
          staleTime: 5 * 60 * 1000,
        }),
      ]);
    } else {
      await Promise.allSettled([
        queryClient.prefetchQuery({
          queryKey: queryKeys.projects.list(),
          queryFn: async () => {
            const res = await apiFetch<any>('/api/projects');
            return Array.isArray(res.data) ? res.data : res.data?.projects || [];
          },
          staleTime: 5 * 60 * 1000,
        }),
        queryClient.prefetchQuery({
          queryKey: queryKeys.submissions.my(),
          queryFn: async () => {
            const res = await apiFetch<any>('/api/submissions/my');
            return {
              submissions: res.data?.submissions || [],
              stats: res.data?.stats || { total: 0, pending: 0, approved: 0, rejected: 0 },
            };
          },
          staleTime: 5 * 60 * 1000,
        }),
        queryClient.prefetchQuery({
          queryKey: queryKeys.expenses.list(),
          queryFn: async () => {
            const res = await apiFetch<any>('/api/expenses');
            const list = Array.isArray(res.data) ? res.data : res.data?.expenses || [];
            return { expenses: list, indicators: res.indicators || res.data?.indicators || {} };
          },
          staleTime: 5 * 60 * 1000,
        }),
        queryClient.prefetchQuery({
          queryKey: queryKeys.materials.list(),
          queryFn: async () => {
            const res = await apiFetch<any>('/api/materials');
            return Array.isArray(res.data) ? res.data : res.data?.materials || [];
          },
          staleTime: 5 * 60 * 1000,
        }),
        queryClient.prefetchQuery({
          queryKey: queryKeys.labour.byProject('ALL'),
          queryFn: async () => {
            const res = await apiFetch<any>('/api/labour');
            return Array.isArray(res.data) ? res.data : res.data?.records || [];
          },
          staleTime: 5 * 60 * 1000,
        }),
      ]);
    }
  } catch (err) {
    console.warn('[prefetchEssentialData] Background prefetch warning:', err);
  }
}
