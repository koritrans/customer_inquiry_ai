import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { publicProcedure, router } from "./_core/trpc";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  getAllInquiryExamples,
  insertInquiryExample,
  getConversationsBySessionId,
  insertConversation,
  getStatistics,
  deleteAllInquiryExamples,
  deduplicateInquiryExamples,
} from "./db";
import { invokeLLM } from "./_core/llm";
import { nanoid } from "nanoid";
import * as XLSX from "xlsx";

/**
 * 類似度スコアを計算（簡易版：共通単語数）
 */
function calculateSimilarity(query: string, target: string): number {
  const queryWords = query.toLowerCase().split(/\s+/);
  const targetWords = target.toLowerCase().split(/\s+/);
  const commonWords = queryWords.filter((word) =>
    targetWords.some((tword) => tword.includes(word) || word.includes(tword))
  );
  return commonWords.length / Math.max(queryWords.length, 1);
}

/**
 * 問い合わせから類似事例を検索
 */
function findSimilarExamples(
  inquiry: string,
  examples: Array<{ inquiry: string; answer: string }>,
  limit: number = 5
) {
  const scored = examples.map((ex) => ({
    ...ex,
    score: calculateSimilarity(inquiry, ex.inquiry),
  }));
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ score, ...ex }) => ex);
}

export const appRouter = router({
  system: systemRouter,
  auth: router({
    checkAuth: publicProcedure
      .input(z.object({ password: z.string() }))
      .mutation(({ input, ctx }) => {
        const isValid = input.password === "oppomailAI";
        if (!isValid) {
          throw new TRPCError({
            code: "UNAUTHORIZED",
            message: "パスワードが正しくありません",
          });
        }

        const cookieOptions = getSessionCookieOptions(ctx.req);
        ctx.res.cookie(COOKIE_NAME, "authenticated", cookieOptions);
        return { success: true };
      }),

    me: publicProcedure.query(({ ctx }) => {
      return { authenticated: true };
    }),

    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true };
    }),
  }),

  inquiry: router({
    /**
     * Excelファイルアップロード・取り込み
     * Base64エンコードされたExcelファイルを受け取り、A列・B列を抽出してDB保存
     */
    uploadExcel: publicProcedure
      .input(
        z.object({
          fileBase64: z.string(),
          fileName: z.string(),
          mode: z.enum(["add", "replace", "deduplicate"]),
        })
      )
      .mutation(async ({ input }) => {
        try {
          // Base64をバイナリに変換
          const binaryString = Buffer.from(input.fileBase64, "base64").toString(
            "binary"
          );
          const workbook = XLSX.read(binaryString, { type: "binary" });
          const sheetName = workbook.SheetNames[0];
          if (!sheetName) {
            throw new Error("Excelファイルが空です");
          }

          const worksheet = workbook.Sheets[sheetName];
          const rows = XLSX.utils.sheet_to_json<Record<string, string>>(
            worksheet,
            { header: 1 }
          ) as unknown as Array<unknown[]>;

          // A列・B列を抽出
          const examples: Array<{ inquiry: string; answer: string }> = [];
          for (const row of rows) {
            const typedRow = row as Array<unknown>;
            const inquiry = String(typedRow[0] || "").trim();
            const answer = String(typedRow[1] || "").trim();

            if (inquiry && answer) {
              examples.push({ inquiry, answer });
            }
          }

          if (examples.length === 0) {
            throw new Error("有効なデータが見つかりません");
          }

          // モード別処理
          if (input.mode === "replace") {
            // 既存データをすべて削除
            await deleteAllInquiryExamples();
          }

          // データを挿入
          for (const example of examples) {
            await insertInquiryExample(example.inquiry, example.answer);
          }

          // 重複削除モード
          if (input.mode === "deduplicate") {
            await deduplicateInquiryExamples();
          }

          return { success: true, count: examples.length };
        } catch (error) {
          console.error("Excel upload error:", error);
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: `ファイル処理エラー: ${error instanceof Error ? error.message : "不明なエラー"}`,
          });
        }
      }),

    /**
     * AI回答生成
     * 問い合わせ内容を受け取り、DBの類似事例を参照してLLMで回答を生成
     */
    generateResponse: publicProcedure
      .input(
        z.object({
          inquiry: z.string(),
          sessionId: z.string().optional(),
        })
      )
      .mutation(async ({ input }) => {
        try {
          const examples = await getAllInquiryExamples();

          if (examples.length === 0) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "データベースに事例がありません。先にExcelファイルを取り込んでください。",
            });
          }

          // 類似事例を検索
          const similarExamples = findSimilarExamples(input.inquiry, examples);

          // プロンプト構築
          const examplesText = similarExamples
            .map(
              (ex, i) =>
                `【参考事例${i + 1}】\n質問: ${ex.inquiry}\n回答: ${ex.answer}`
            )
            .join("\n\n");

          const systemPrompt = `あなたはカスタマーサポート専門のAIアシスタントです。
以下の参考事例を参考にしながら、顧客からの問い合わせに対して、NPS10点が取れるような共感的で丁寧な日本語で回答してください。

【重要な対応方針】
- 顧客の気持ちに共感し、理解していることを示す
- 問題解決に向けて前向きで建設的なアプローチを提案する
- 敬語を使い、丁寧で温かみのある言葉遣いを心がける
- 不明な点は正直に認め、確認や調査を提案する
- 回答は簡潔で分かりやすく、段階的に説明する

【参考事例】
${examplesText}`;

          const userMessage = `顧客からの問い合わせ:\n${input.inquiry}`;

          const response = await invokeLLM({
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: userMessage },
            ],
          });

          const responseText =
            response.choices[0]?.message?.content || "回答を生成できませんでした";

          return {
            response: responseText,
            sessionId: input.sessionId,
          };
        } catch (error) {
          console.error("Generate response error:", error);
          if (error instanceof TRPCError) throw error;
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: `回答生成エラー: ${error instanceof Error ? error.message : "不明なエラー"}`,
          });
        }
      }),

    /**
     * 会話履歴保存
     * 新規作成モード・ラリーモード両方で使用
     * ラリーモード時はターン数（1～4）を検証
     */
    saveConversation: publicProcedure
      .input(
        z.object({
          sessionId: z.string().optional(),
          turnNumber: z.number().min(1).max(4),
          userInquiry: z.string(),
          aiResponse: z.string(),
        })
      )
      .mutation(async ({ input }) => {
        const sessionId = input.sessionId || nanoid();
        const isRallyMode = !!input.sessionId; // sessionIdがあればラリーモード

        // ラリーモード時のターン検証
        if (isRallyMode) {
          const existingTurns = await getConversationsBySessionId(sessionId);

          // 4ターン上限チェック
          if (input.turnNumber > 4) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "ラリーモードは最大4往復までです",
            });
          }

          // 既に同じターンが存在する場合はエラー
          if (existingTurns.some((t) => t.turnNumber === input.turnNumber)) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: `ターン${input.turnNumber}は既に保存されています`,
            });
          }
        }

        await insertConversation(
          sessionId,
          input.turnNumber,
          input.userInquiry,
          input.aiResponse
        );
        return { sessionId, success: true };
      }),

    /**
     * 会話履歴取得
     * ラリーモード用：同一セッションの全ターンを取得
     */
    getConversation: publicProcedure
      .input(z.object({ sessionId: z.string() }))
      .query(async ({ input }) => {
        return getConversationsBySessionId(input.sessionId);
      }),

    /**
     * 統計情報取得
     * 登録件数、最終取り込み日時、本日の取り込み件数
     */
    getStatistics: publicProcedure.query(async () => {
      return getStatistics();
    }),

    /**
     * 問い合わせ例一覧取得
     */
    getExamples: publicProcedure.query(async () => {
      return getAllInquiryExamples();
    }),
  }),
});

export type AppRouter = typeof appRouter;
