import { trpc } from "@/lib/trpc";
import { useCallback, useEffect, useMemo } from "react";

type UseAuthOptions = {
  redirectOnUnauthenticated?: boolean;
  redirectPath?: string;
};

export function useAuth(options?: UseAuthOptions) {
  const { redirectOnUnauthenticated = false, redirectPath = "/login" } =
    options ?? {};
  const utils = trpc.useUtils();

  /**
   * パスワード認証状態を確認
   */
  const checkAuthQuery = trpc.auth.checkAuth.useQuery(undefined, {
    retry: false,
    refetchOnWindowFocus: false,
  });

  const logoutMutation = trpc.auth.logout.useMutation({
    onSuccess: () => {
      utils.auth.checkAuth.invalidate();
    },
  });

  const logout = useCallback(async () => {
    try {
      await logoutMutation.mutateAsync();
    } catch (error) {
      console.error("Logout failed:", error);
    } finally {
      utils.auth.checkAuth.invalidate();
    }
  }, [logoutMutation, utils]);

  const state = useMemo(() => {
    return {
      user: checkAuthQuery.data?.isAuthenticated ? { authenticated: true } : null,
      loading: checkAuthQuery.isLoading || logoutMutation.isPending,
      error: checkAuthQuery.error ?? logoutMutation.error ?? null,
      isAuthenticated: checkAuthQuery.data?.isAuthenticated ?? false,
    };
  }, [
    checkAuthQuery.data,
    checkAuthQuery.error,
    checkAuthQuery.isLoading,
    logoutMutation.error,
    logoutMutation.isPending,
  ]);

  useEffect(() => {
    if (!redirectOnUnauthenticated) return;
    if (checkAuthQuery.isLoading || logoutMutation.isPending) return;
    if (state.isAuthenticated) return;
    if (typeof window === "undefined") return;
    if (window.location.pathname === redirectPath) return;

    window.location.href = redirectPath;
  }, [
    redirectOnUnauthenticated,
    redirectPath,
    logoutMutation.isPending,
    checkAuthQuery.isLoading,
    state.isAuthenticated,
  ]);

  return {
    ...state,
    refresh: () => checkAuthQuery.refetch(),
    logout,
  };
}
