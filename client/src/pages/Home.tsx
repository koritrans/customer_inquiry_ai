import { useState, useEffect } from "react";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { Lock, Leaf } from "lucide-react";

export default function Home() {
  const { isAuthenticated, loading } = useAuth();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  // 既に認証済みの場合はダッシュボードへリダイレクト
  useEffect(() => {
    if (isAuthenticated && !loading) {
      window.location.href = "/dashboard";
    }
  }, [isAuthenticated, loading]);

  const loginMutation = trpc.auth.login.useMutation({
    onSuccess: () => {
      window.location.href = "/dashboard";
    },
    onError: (err) => {
      setError(err.message || "ログインに失敗しました");
    },
  });

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setIsLoading(true);

    try {
      await loginMutation.mutateAsync({ password });
    } catch (err) {
      console.error("Login error:", err);
    } finally {
      setIsLoading(false);
    }
  };

  // 認証中
  if (loading) {
    return (
      <div className="min-h-screen bg-cream flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[#10b981] mx-auto mb-4"></div>
          <p className="text-navy">読み込み中...</p>
        </div>
      </div>
    );
  }

  // 既に認証済みの場合は何も表示しない（useEffectでリダイレクト）
  if (isAuthenticated) {
    return null;
  }

  return (
    <div className="min-h-screen bg-cream flex items-center justify-center px-4 relative overflow-hidden">
      {/* 背景装飾 - グリーンテーマ */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-20 right-10 w-64 h-64 bg-[#10b981]/8 rounded-full blur-3xl"></div>
        <div className="absolute bottom-20 left-10 w-80 h-80 bg-[#34d399]/6 rounded-full blur-3xl"></div>
        <div className="absolute top-1/2 left-1/2 w-96 h-96 bg-[#14b8a6]/5 rounded-full blur-3xl transform -translate-x-1/2 -translate-y-1/2"></div>
      </div>

      {/* ログインカード */}
      <div className="relative z-10 w-full max-w-md">
        <div className="card-elevated animate-fade-in bg-white border-2 border-[#d1fae5]">
          {/* ヘッダー */}
          <div className="text-center mb-8">
            <div className="flex justify-center mb-4">
              <div className="p-4 bg-gradient-to-br from-[#10b981]/10 to-[#34d399]/10 rounded-full border border-[#d1fae5]">
                <Leaf className="w-8 h-8 text-[#10b981]" />
              </div>
            </div>
            <h1 className="text-3xl font-bold text-navy mb-2">
              お問い合わせ対応AI
            </h1>
            <p className="text-secondary text-sm">
              パスワードを入力してログインしてください
            </p>
          </div>

          {/* ログインフォーム */}
          <form onSubmit={handleLogin} className="space-y-6">
            {/* パスワード入力 */}
            <div>
              <label className="label-navy">パスワード</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="パスワードを入力"
                className="input-cream"
                disabled={isLoading}
                autoFocus
              />
              {error && (
                <p className="helper-text text-red-500 mt-2">{error}</p>
              )}
            </div>

            {/* ログインボタン */}
            <button
              type="submit"
              disabled={isLoading || !password}
              className="btn-gold w-full disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isLoading ? "ログイン中..." : "ログイン"}
            </button>
          </form>

          {/* フッター */}
          <div className="mt-6 pt-6 border-t border-[#d1fae5]">
            <p className="text-xs text-secondary text-center">
              このアプリケーションはパスワードで保護されています。
              <br />
              管理者からパスワードをお受け取りください。
            </p>
          </div>
        </div>

        {/* 下部装飾 */}
        <div className="mt-8 text-center">
          <div className="divider-green mb-6"></div>
          <p className="text-xs text-secondary">
            モダングリーンデザイン × AI回答生成
          </p>
        </div>
      </div>
    </div>
  );
}
