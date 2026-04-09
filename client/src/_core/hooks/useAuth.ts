import { trpc } from "@/lib/trpc";
import { useCallback, useEffect, useMemo, useState } from "react";

type UseAuthOptions = {
  redirectOnUnauthenticated?: boolean;
  redirectPath?: string;
};

export function useAuth(options?: UseAuthOptions) {
  const { redirectOnUnauthenticated = false, redirectPath = "/login" } =
    options ?? {};
  const utils = trpc.useUtils();
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [loading, setLoading] = useState(true);

  /**
   * ページロード時に認証状態をチェック
   */
  useEffect(() => {
    const checkAuth = async () => {
      try {
        // クッキーから認証状態を確認（簡易版）
        const response = await fetch("/api/trpc/auth.me");
        if (response.ok) {
          setIsAuthenticated(true);
        } else {
          setIsAuthenticated(false);
        }
      } catch (error) {
        setIsAuthenticated(false);
      } finally {
        setLoading(false);
      }
    };

    checkAuth();
  }, []);

  const logoutMutation = trpc.auth.logout.useMutation({
    onSuccess: () => {
      setIsAuthenticated(false);
    },
  });

  const logout = useCallback(async () => {
    try {
      await logoutMutation.mutateAsync();
      setIsAuthenticated(false);
    } catch (error) {
      console.error("Logout failed:", error);
    }
  }, [logoutMutation]);

  const state = useMemo(() => {
    return {
      user: isAuthenticated ? { authenticated: true } : null,
      loading,
      error: logoutMutation.error ?? null,
      isAuthenticated,
    };
  }, [isAuthenticated, loading, logoutMutation.error]);

  useEffect(() => {
    if (!redirectOnUnauthenticated) return;
    if (loading || logoutMutation.isPending) return;
    if (isAuthenticated) return;
    if (typeof window === "undefined") return;
    if (window.location.pathname === redirectPath) return;

    window.location.href = redirectPath;
  }, [
    redirectOnUnauthenticated,
    redirectPath,
    logoutMutation.isPending,
    loading,
    isAuthenticated,
  ]);

  return {
    ...state,
    refresh: () => {
      setLoading(true);
      // 認証状態を再チェック
      const checkAuth = async () => {
        try {
          const response = await fetch("/api/trpc/auth.me");
          if (response.ok) {
            setIsAuthenticated(true);
          } else {
            setIsAuthenticated(false);
          }
        } catch (error) {
          setIsAuthenticated(false);
        } finally {
          setLoading(false);
        }
      };
      checkAuth();
    },
    logout,
  };
}
