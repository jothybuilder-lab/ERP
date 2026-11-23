import { QueryClient } from '@tanstack/react-query';

/**
 * Enterprise QueryClient Configuration for Jothy Builder Construction ERP
 * - staleTime: 5 minutes (data remains fresh across internal page transitions)
 * - gcTime: 30 minutes (cached data is kept in memory)
 * - refetchOnWindowFocus: false (avoids disruptive flickering when switching tabs/windows)
 * - refetchOnMount: false (serves cached data immediately without blocking spinners)
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000, // 5 minutes
      gcTime: 30 * 60 * 1000,    // 30 minutes
      refetchOnWindowFocus: false,
      refetchOnMount: false,
      refetchOnReconnect: true,
      retry: 1,
    },
    mutations: {
      retry: 0,
    },
  },
});

/**
 * Purges the entire cache upon user logout or role switch
 * to guarantee strict role-based data isolation.
 */
export function purgeAppCache(): void {
  queryClient.clear();
}
