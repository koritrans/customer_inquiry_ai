import { useState, useEffect } from "react";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { Upload, MessageSquare, Repeat2, LogOut } from "lucide-react";
import { Streamdown } from "streamdown";

type Mode = "upload" | "create" | "rally";

interface RallyTurn {
  inquiry: string;
  response: string;
}

export default function Dashboard() {
  const { isAuthenticated, logout } = useAuth();
  const [mode, setMode] = useState<Mode>("upload");
  const [isLoading, setIsLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [messageType, setMessageType] = useState<"success" | "error" | "">("");

  // 新規作成モード
  const [createInquiry, setCreateInquiry] = useState("");
  const [createResponse, setCreateResponse] = useState("");

  // ラリーモード
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [rallyInquiries, setRallyInquiries] = useState<string[]>(["", "", "", ""]);
  const [rallyResponses, setRallyResponses] = useState<string[]>(["", "", "", ""]);

  // Excel取り込みモード
  const [uploadMode, setUploadMode] = useState<"add" | "replace" | "deduplicate">("add");

  // Queries
  const statisticsQuery = trpc.inquiry.getStatistics.useQuery(undefined, {
    refetchInterval: 5000, // 5秒ごとに更新
  });

  // Mutations
  const uploadExcelMutation = trpc.inquiry.uploadExcel.useMutation();
  const generateResponseMutation = trpc.inquiry.generateResponse.useMutation();
  const saveConversationMutation = trpc.inquiry.saveConversation.useMutation();

  // Excel取り込み後に統計情報を更新
  useEffect(() => {
    if (uploadExcelMutation.isSuccess) {
      statisticsQuery.refetch();
    }
  }, [uploadExcelMutation.isSuccess, statisticsQuery]);

  const showMessage = (text: string, type: "success" | "error") => {
    setMessage(text);
    setMessageType(type);
    setTimeout(() => setMessage(""), 5000);
  };

  // Excel取り込み処理（async/await正しい制御）
  const handleExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsLoading(true);
    try {
      const fileBuffer = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (event) => {
          const result = event.target?.result as string;
          if (!result) {
            reject(new Error("ファイルの読み込みに失敗しました"));
            return;
          }
          resolve(result);
        };
        reader.onerror = () => {
          reject(new Error("ファイルの読み込みエラーが発生しました"));
        };
        reader.readAsDataURL(file);
      });

      // Base64文字列を抽出
      const base64 = fileBuffer.includes(",") ? fileBuffer.split(",")[1] : fileBuffer;
      if (!base64) {
        showMessage("ファイル形式が無効です", "error");
        setIsLoading(false);
        return;
      }

      // APIに送信
      const response = await uploadExcelMutation.mutateAsync({
        fileBase64: base64,
        fileName: file.name,
        mode: uploadMode,
      });

      const now = new Date();
      const dateStr = now.toLocaleString("ja-JP");
      const modeLabel = uploadMode === "add" ? "追加" : uploadMode === "replace" ? "置き換え" : "重複削除";
      showMessage(
        `✓ ${response.count}件を${modeLabel}しました (${dateStr})`,
        "success"
      );
      e.target.value = "";
    } catch (err: any) {
      console.error("Upload error:", err);
      showMessage(
        err.message || "ファイルの取り込みに失敗しました",
        "error"
      );
    } finally {
      setIsLoading(false);
    }
  };

  // 新規作成モード：回答生成
  const handleGenerateCreate = async () => {
    if (!createInquiry.trim()) {
      showMessage("問い合わせ内容を入力してください", "error");
      return;
    }

    setIsLoading(true);
    try {
      const response = await generateResponseMutation.mutateAsync({
        inquiry: createInquiry,
      });
      const responseText = typeof response.response === 'string' ? response.response : JSON.stringify(response.response);
      setCreateResponse(responseText);

      // 会話を保存
      await saveConversationMutation.mutateAsync({
        turnNumber: 1,
        userInquiry: createInquiry,
        aiResponse: responseText,
      });
    } catch (err: any) {
      showMessage(
        err.message || "回答生成に失敗しました",
        "error"
      );
    } finally {
      setIsLoading(false);
    }
  };

  // ラリーモード：回答生成
  const handleGenerateRally = async () => {
    // 最後に入力された問い合わせまでを処理
    const lastFilledIndex = rallyInquiries.findLastIndex((q) => q.trim());
    if (lastFilledIndex === -1) {
      showMessage("問い合わせを入力してください", "error");
      return;
    }

    setIsLoading(true);
    try {
      const newResponses = [...rallyResponses];

      for (let i = 0; i <= lastFilledIndex; i++) {
        const inquiry = rallyInquiries[i];
        if (!inquiry.trim()) continue;

        // 既に回答がある場合はスキップ
        if (newResponses[i]?.trim()) continue;

        // 過去のやり取りをすべて含めたプロンプトを構築
        let fullInquiry = inquiry;
        if (i > 0) {
          const previousContext: string[] = [];
          for (let j = 0; j < i; j++) {
            if (rallyInquiries[j]?.trim() && newResponses[j]?.trim()) {
              previousContext.push(`【${j + 1}往復目】\nユーザー: ${rallyInquiries[j]}\nAI: ${newResponses[j]}`);
            }
          }
          if (previousContext.length > 0) {
            fullInquiry = `これまでのやり取り:\n${previousContext.join("\n\n")}\n\n【${i + 1}往復目】\n新しい質問: ${inquiry}`;
          }
        }

        const response = await generateResponseMutation.mutateAsync({
          inquiry: fullInquiry,
          sessionId: sessionId || undefined,
        });
        const responseText = typeof response.response === 'string' ? response.response : JSON.stringify(response.response);

        newResponses[i] = responseText;

        // 会話を保存
        const result = await saveConversationMutation.mutateAsync({
          sessionId: sessionId || undefined,
          turnNumber: i + 1,
          userInquiry: inquiry,
          aiResponse: responseText,
        });

        if (!sessionId) {
          setSessionId(result.sessionId);
        }
      }

      setRallyResponses(newResponses);
      showMessage("回答を生成しました", "success");
    } catch (err: any) {
      showMessage(
        err.message || "回答生成に失敗しました",
        "error"
      );
    } finally {
      setIsLoading(false);
    }
  };

  // ラリーモードリセット
  const handleRallyReset = () => {
    setSessionId(null);
    setRallyInquiries(["", "", "", ""]);
    setRallyResponses(["", "", "", ""]);
  };

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-[#f0fdf4] to-[#dcfce7] flex items-center justify-center p-4">
        <div className="text-center text-[#1f2937]">
          <p className="text-lg">認証が必要です</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#f0fdf4] to-[#dcfce7]">
      {/* ヘッダー */}
      <header className="bg-white border-b-2 border-[#10b981] shadow-sm">
        <div className="max-w-6xl mx-auto px-4 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-gradient-to-br from-[#10b981] to-[#34d399] rounded-full flex items-center justify-center text-white font-bold">
              AI
            </div>
            <h1 className="text-2xl font-bold text-navy">お問い合わせ対応AI</h1>
          </div>
          <button
            onClick={logout}
            className="flex items-center gap-2 px-4 py-2 text-[#10b981] border border-[#10b981] rounded-lg hover:bg-[#f0fdf4] transition-colors"
          >
            <LogOut className="w-4 h-4" />
            ログアウト
          </button>
        </div>

        {/* 統計情報 */}
        {statisticsQuery.data && (
          <div className="bg-[#f0fdf4] border-t border-[#d1fae5] px-4 py-3">
            <div className="max-w-6xl mx-auto flex gap-6 text-sm">
              <div>
                <span className="text-secondary">登録件数:</span>
                <span className="font-bold text-navy ml-2">{statisticsQuery.data.totalCount}件</span>
              </div>
              <div>
                <span className="text-secondary">本日取り込み:</span>
                <span className="font-bold text-navy ml-2">{statisticsQuery.data.todayCount}件</span>
              </div>
              <div>
                <span className="text-secondary">最終更新:</span>
                <span className="font-bold text-navy ml-2">
                  {statisticsQuery.data.lastUploadedAt
                    ? new Date(statisticsQuery.data.lastUploadedAt).toLocaleString("ja-JP")
                    : "未取り込み"}
                </span>
              </div>
            </div>
          </div>
        )}
      </header>

      {/* メッセージ表示 */}
      {message && (
        <div
          className={`max-w-6xl mx-auto mt-4 px-4 py-3 rounded-lg ${
            messageType === "success"
              ? "bg-green-100 text-green-800"
              : "bg-red-100 text-red-800"
          }`}
        >
          {message}
        </div>
      )}

      {/* メインコンテンツ */}
      <main className="max-w-6xl mx-auto px-4 py-8">
        {/* モード切り替えボタン */}
        <div className="flex gap-4 mb-8 flex-wrap">
          <button
            onClick={() => {
              setMode("upload");
              setCreateInquiry("");
              setCreateResponse("");
            }}
            className={`flex items-center gap-2 px-6 py-3 rounded-lg font-semibold transition-all ${
              mode === "upload"
                ? "btn-gold"
                : "bg-white border-2 border-[#10b981] text-[#10b981] hover:bg-[#ecfdf5]"
            }`}
          >
            <Upload className="w-5 h-5" />
            Excel取り込み
          </button>

          <button
            onClick={() => {
              setMode("create");
              setCreateInquiry("");
              setCreateResponse("");
            }}
            className={`flex items-center gap-2 px-6 py-3 rounded-lg font-semibold transition-all ${
              mode === "create"
                ? "btn-gold"
                : "bg-white border-2 border-[#10b981] text-[#10b981] hover:bg-[#ecfdf5]"
            }`}
          >
            <MessageSquare className="w-5 h-5" />
            新規作成
          </button>

          <button
            onClick={() => {
              setMode("rally");
              handleRallyReset();
            }}
            className={`flex items-center gap-2 px-6 py-3 rounded-lg font-semibold transition-all ${
              mode === "rally"
                ? "btn-gold"
                : "bg-white border-2 border-[#10b981] text-[#10b981] hover:bg-[#ecfdf5]"
            }`}
          >
            <Repeat2 className="w-5 h-5" />
            ラリーモード
          </button>
        </div>

        {/* Excel取り込みモード */}
        {mode === "upload" && (
          <div className="card-elevated">
            <h2 className="text-2xl font-bold text-navy mb-6">
              Excelファイル取り込み
            </h2>
            <p className="text-secondary mb-6">
              A列に問い合わせ内容、B列に回答内容が入ったExcelファイルをアップロードしてください。
              <br />
              取り込まれたデータはデータベースに永続保存され、AI回答生成時に参照されます。
            </p>

            <div className="mb-6 p-4 bg-[#f0fdf4] border border-[#10b981] rounded-lg">
              <p className="text-sm font-semibold text-navy mb-3">取り込み方法を選択：</p>
              <div className="flex gap-4 flex-wrap">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="upload-mode"
                    value="add"
                    checked={uploadMode === "add"}
                    onChange={(e) => setUploadMode(e.target.value as "add" | "replace" | "deduplicate")}
                    className="w-4 h-4"
                  />
                  <span className="text-navy">追加（既存データに追加）</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="upload-mode"
                    value="replace"
                    checked={uploadMode === "replace"}
                    onChange={(e) => setUploadMode(e.target.value as "add" | "replace" | "deduplicate")}
                    className="w-4 h-4"
                  />
                  <span className="text-navy">置き換え（既存データを削除して新しいデータを追加）</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="upload-mode"
                    value="deduplicate"
                    checked={uploadMode === "deduplicate"}
                    onChange={(e) => setUploadMode(e.target.value as "add" | "replace" | "deduplicate")}
                    className="w-4 h-4"
                  />
                  <span className="text-navy">重複削除（重複を削除）</span>
                </label>
              </div>
            </div>

            <div className="border-2 border-dashed border-[#d4af37] rounded-lg p-8 text-center hover:bg-[#faf6f1] transition-colors">
              <input
                type="file"
                accept=".xlsx,.xls"
                onChange={handleExcelUpload}
                disabled={isLoading}
                className="hidden"
                id="excel-upload"
              />
              <label
                htmlFor="excel-upload"
                className="cursor-pointer flex flex-col items-center gap-4"
              >
                <Upload className="w-12 h-12 text-[#d4af37]" />
                <div>
                  <p className="font-semibold text-navy">
                    ファイルをドラッグ&ドロップ
                  </p>
                  <p className="text-sm text-secondary">
                    または、クリックしてファイルを選択
                  </p>
                </div>
              </label>
            </div>
          </div>
        )}

        {/* 新規作成モード */}
        {mode === "create" && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            {/* 入力セクション */}
            <div className="card-elevated">
              <h2 className="text-xl font-bold text-navy mb-4">問い合わせ内容</h2>
              <textarea
                value={createInquiry}
                onChange={(e) => setCreateInquiry(e.target.value)}
                placeholder="顧客からの問い合わせ内容を入力してください"
                className="w-full h-32 p-4 border border-[#d1fae5] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#10b981]"
              />
              <button
                onClick={handleGenerateCreate}
                disabled={isLoading}
                className="mt-4 w-full btn-gold disabled:opacity-50"
              >
                {isLoading ? "生成中..." : "回答を生成"}
              </button>
            </div>

            {/* 出力セクション */}
            <div className="card-elevated">
              <h2 className="text-xl font-bold text-navy mb-4">AI生成回答（編集可能）</h2>
              <textarea
                value={createResponse}
                onChange={(e) => setCreateResponse(e.target.value)}
                placeholder="生成された回答がここに表示されます"
                className="w-full h-32 p-4 border border-[#d1fae5] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#10b981]"
              />
            </div>
          </div>
        )}

        {/* ラリーモード */}
        {mode === "rally" && (
          <div className="space-y-6">
            {/* 1往復目 */}
            <div className="card-elevated">
              <h3 className="text-lg font-bold text-navy mb-4">1往復目</h3>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div>
                  <label className="block text-sm font-semibold text-navy mb-2">問い合わせ内容</label>
                  <textarea
                    value={rallyInquiries[0]}
                    onChange={(e) => {
                      const newInquiries = [...rallyInquiries];
                      newInquiries[0] = e.target.value;
                      setRallyInquiries(newInquiries);
                    }}
                    placeholder="1通目の問い合わせを入力"
                    className="w-full h-24 p-3 border border-[#d1fae5] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#10b981]"
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-navy mb-2">AI生成回答（編集可能）</label>
                  <textarea
                    value={rallyResponses[0]}
                    onChange={(e) => {
                      const newResponses = [...rallyResponses];
                      newResponses[0] = e.target.value;
                      setRallyResponses(newResponses);
                    }}
                    placeholder="生成された回答がここに表示されます"
                    className="w-full h-24 p-3 border border-[#d1fae5] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#10b981]"
                  />
                </div>
              </div>
            </div>

            {/* 2往復目 */}
            <div className="card-elevated">
              <h3 className="text-lg font-bold text-navy mb-4">2往復目</h3>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div>
                  <label className="block text-sm font-semibold text-navy mb-2">問い合わせ内容</label>
                  <textarea
                    value={rallyInquiries[1]}
                    onChange={(e) => {
                      const newInquiries = [...rallyInquiries];
                      newInquiries[1] = e.target.value;
                      setRallyInquiries(newInquiries);
                    }}
                    placeholder="2通目の問い合わせを入力"
                    className="w-full h-24 p-3 border border-[#d1fae5] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#10b981]"
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-navy mb-2">AI生成回答（編集可能）</label>
                  <textarea
                    value={rallyResponses[1]}
                    onChange={(e) => {
                      const newResponses = [...rallyResponses];
                      newResponses[1] = e.target.value;
                      setRallyResponses(newResponses);
                    }}
                    placeholder="生成された回答がここに表示されます"
                    className="w-full h-24 p-3 border border-[#d1fae5] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#10b981]"
                  />
                </div>
              </div>
            </div>

            {/* 3往復目 */}
            <div className="card-elevated">
              <h3 className="text-lg font-bold text-navy mb-4">3往復目</h3>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div>
                  <label className="block text-sm font-semibold text-navy mb-2">問い合わせ内容</label>
                  <textarea
                    value={rallyInquiries[2]}
                    onChange={(e) => {
                      const newInquiries = [...rallyInquiries];
                      newInquiries[2] = e.target.value;
                      setRallyInquiries(newInquiries);
                    }}
                    placeholder="3通目の問い合わせを入力"
                    className="w-full h-24 p-3 border border-[#d1fae5] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#10b981]"
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-navy mb-2">AI生成回答（編集可能）</label>
                  <textarea
                    value={rallyResponses[2]}
                    onChange={(e) => {
                      const newResponses = [...rallyResponses];
                      newResponses[2] = e.target.value;
                      setRallyResponses(newResponses);
                    }}
                    placeholder="生成された回答がここに表示されます"
                    className="w-full h-24 p-3 border border-[#d1fae5] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#10b981]"
                  />
                </div>
              </div>
            </div>

            {/* 4往復目 */}
            <div className="card-elevated">
              <h3 className="text-lg font-bold text-navy mb-4">4往復目</h3>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div>
                  <label className="block text-sm font-semibold text-navy mb-2">問い合わせ内容</label>
                  <textarea
                    value={rallyInquiries[3]}
                    onChange={(e) => {
                      const newInquiries = [...rallyInquiries];
                      newInquiries[3] = e.target.value;
                      setRallyInquiries(newInquiries);
                    }}
                    placeholder="4通目の問い合わせを入力"
                    className="w-full h-24 p-3 border border-[#d1fae5] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#10b981]"
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-navy mb-2">AI生成回答（編集可能）</label>
                  <textarea
                    value={rallyResponses[3]}
                    onChange={(e) => {
                      const newResponses = [...rallyResponses];
                      newResponses[3] = e.target.value;
                      setRallyResponses(newResponses);
                    }}
                    placeholder="生成された回答がここに表示されます"
                    className="w-full h-24 p-3 border border-[#d1fae5] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#10b981]"
                  />
                </div>
              </div>
            </div>

            {/* 生成ボタン */}
            <div className="flex gap-4">
              <button
                onClick={handleGenerateRally}
                disabled={isLoading}
                className="flex-1 btn-gold disabled:opacity-50"
              >
                {isLoading ? "生成中..." : "回答を生成"}
              </button>
              <button
                onClick={handleRallyReset}
                className="px-6 py-3 bg-white border-2 border-[#10b981] text-[#10b981] rounded-lg font-semibold hover:bg-[#ecfdf5] transition-all"
              >
                リセット
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
