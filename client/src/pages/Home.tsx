import { useState, useEffect } from "react";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { Lock } from "lucide-react";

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
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[#d4af37] mx-auto mb-4"></div>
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
    <div className="min-h-screen bg-cream flex items-center justify-center px-4">
      {/* 背景装飾 */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-20 right-10 w-64 h-64 bg-[#d4af37]/5 rounded-full blur-3xl"></div>
        <div className="absolute bottom-20 left-10 w-80 h-80 bg-[#d4af37]/3 rounded-full blur-3xl"></div>
      </div>

      {/* ログインカード */}
      <div className="relative z-10 w-full max-w-md">
        <div className="card-elevated animate-fade-in">
          {/* ヘッダー */}
          <div className="text-center mb-8">
            <div className="flex justify-center mb-4">
              <div className="p-3 bg-[#d4af37]/10 rounded-full">
                <Lock className="w-8 h-8 text-[#d4af37]" />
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
          <div className="mt-6 pt-6 border-t border-[#e0d5c7]">
            <p className="text-xs text-secondary text-center">
              このアプリケーションはパスワードで保護されています。
              <br />
              管理者からパスワードをお受け取りください。
            </p>
          </div>
        </div>

        {/* 下部装飾 */}
        <div className="mt-8 text-center">
          <div className="divider-gold mb-6"></div>
          <p className="text-xs text-secondary">
            神聖幾何学デザイン × AI回答生成
          </p>
        </div>
      </div>
    </div>
  );
}
