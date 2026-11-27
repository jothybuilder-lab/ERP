import { QueryClient } from '@tanstack/react-query';

/**
 * Enterprise QueryClient Configuration for Jothy Builder Construction ERP
 * - staleTime: 5 minutes (data remains fresh across internal page transitions)
 * - gcTime: 30 minutes (cached data is kept in memory)
 * - refetchOnWindowFocus: false (avoids disruptive flickering when switching tabs/windows)
 * - refetchOnMount: true — cached data still renders instantly, and a background refetch happens
 *   ONLY when the cache entry is stale. This matters because mutations (e.g. a project status change
 *   on the Projects page) invalidate queries that are not currently mounted (e.g. the workspace
 *   detail). With `false`, those invalidated entries were never refetched and screens showed stale
 *   data such as an old project status. Fresh (non-invalidated) entries are not refetched.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000, // 5 minutes
      gcTime: 30 * 60 * 1000,    // 30 minutes
      refetchOnWindowFocus: false,
      refetchOnMount: true,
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
