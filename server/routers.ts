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

  /**
   * パスワード認証ルーター
   */
  auth: router({
    /**
     * パスワード認証ログイン
     * 固定パスワード: oppomailAI
     */
    login: publicProcedure
      .input(z.object({ password: z.string() }))
      .mutation(({ input, ctx }) => {
        if (input.password !== "oppomailAI") {
          throw new TRPCError({
            code: "UNAUTHORIZED",
            message: "パスワードが正しくありません",
          });
        }
        const cookieOptions = getSessionCookieOptions(ctx.req);
        const cookieParts = [
          `${COOKIE_NAME}=authenticated`,
          `Path=${cookieOptions.path || "/"}`,
        ];
        if (cookieOptions.httpOnly) {
          cookieParts.push("HttpOnly");
        }
        if (cookieOptions.secure) {
          cookieParts.push("Secure");
        }
        if (cookieOptions.sameSite) {
          cookieParts.push(`SameSite=${cookieOptions.sameSite}`);
        }
        ctx.res.setHeader("set-cookie", cookieParts.join("; "));
        return { success: true };
      }),

    /**
     * 認証状態確認
     */
    checkAuth: publicProcedure.query(({ ctx }) => {
      const cookies = ctx.req.headers.cookie || "";
      const cookieArray = cookies.split("; ");
      const isAuthenticated = cookieArray.some(
        (cookie) =>
          cookie.startsWith(`${COOKIE_NAME}=`) &&
          cookie.includes("authenticated")
      );
      return { isAuthenticated };
    }),

    /**
     * ログアウト
     */
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, cookieOptions);
      return { success: true };
    }),
  }),

  /**
   * 問い合わせ・回答生成ルーター
   */
  inquiry: router({
    /**
     * Excelファイルアップロード・解析
     * Base64エンコードされたExcelファイルを受け取り、A列・B列を抽出してDB取り込み
     */
    uploadExcel: publicProcedure
      .input(
        z.object({
          fileBase64: z.string(),
          fileName: z.string(),
          mode: z.enum(["add", "replace", "deduplicate"]).default("add"),
        })
      )
      .mutation(async ({ input }) => {
        try {
          // 置き換えモード：既存データを削除
          if (input.mode === "replace") {
            await deleteAllInquiryExamples();
          }

          // Base64をバッファに変換
          const buffer = Buffer.from(input.fileBase64, "base64");

          // Excelファイルを読み込み
          const workbook = XLSX.read(buffer, { type: "buffer" });
          const sheetName = workbook.SheetNames[0];
          if (!sheetName) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "Excelファイルにシートが見つかりません",
            });
          }

          const sheet = workbook.Sheets[sheetName];
          const rows = XLSX.utils.sheet_to_json(sheet, { header: 1 });

          // A列・B列を抽出
          const results = [];
          for (const row of rows as any[]) {
            const inquiry = ((row[0] as any) || "").toString().trim();
            const answer = ((row[1] as any) || "").toString().trim();

            if (inquiry && answer) {
              await insertInquiryExample(inquiry, answer);
              results.push({ inquiry, answer });
            }
          }

          if (results.length === 0) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "有効なデータが見つかりません（A列・B列に問い合わせと回答を入力してください）",
            });
          }

          // 重複削除モード：重複を削除
          if (input.mode === "deduplicate") {
            await deduplicateInquiryExamples();
          }

          return { success: true, count: results.length, mode: input.mode };
        } catch (error) {
          if (error instanceof TRPCError) {
            throw error;
          }
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "Excelファイルの解析に失敗しました",
          });
        }
      }),

    /**
     * 全問い合わせ例取得
     * 全ユーザーで共通参照するデータベース
     */
    getExamples: publicProcedure.query(async () => {
      return getAllInquiryExamples();
    }),

    /**
     * 統計情報取得
     * DB登録件数、最終取り込み日時、本日取り込み件数
     */
    getStatistics: publicProcedure.query(async () => {
      return getStatistics();
    }),

    /**
     * AI回答生成
     * 過去の問い合わせ例と会話履歴を参照してNPS10点対応の回答を生成
     */
    generateResponse: publicProcedure
      .input(
        z.object({
          inquiry: z.string(),
          sessionId: z.string().optional(),
        })
      )
      .mutation(async ({ input }) => {
        const examples = await getAllInquiryExamples();

        // 類似事例を検索
        const similarExamples = findSimilarExamples(input.inquiry, examples, 5);
        const examplesContext = similarExamples
          .map((ex) => `Q: ${ex.inquiry}\nA: ${ex.answer}`)
          .join("\n\n");

        // セッションIDがある場合、会話履歴を取得
        let historyContext = "";
        if (input.sessionId) {
          const conversationHistory = await getConversationsBySessionId(
            input.sessionId
          );
          if (conversationHistory.length > 0) {
            historyContext = conversationHistory
              .map(
                (turn) =>
                  `ユーザー: ${turn.userInquiry}\nAI: ${turn.aiResponse}`
              )
              .join("\n\n");
          }
        }

        const systemPrompt = `あなたはカスタマーサポート専門のAIアシスタントです。
NPS10点を獲得するために、以下の原則に従ってください：

1. 顧客の感情に寄り添う共感的な返答
2. 丁寧で親切な日本語表現
3. 問題の解決に向けた具体的なアドバイス
4. 顧客の時間を尊重した簡潔な説明
5. 不確実な場合は誠実に対応

参考となる過去の問い合わせ事例：
${examplesContext}

${
  historyContext
    ? `これまでの会話履歴：
${historyContext}

`
    : ""
}

顧客の新しい問い合わせに対して、NPS10点対応の回答を生成してください。`;

        try {
          const response = await invokeLLM({
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: input.inquiry },
            ],
          });

          const aiResponse =
            response.choices[0]?.message?.content ||
            "申し訳ございません。回答生成に失敗しました。";
          return { response: aiResponse };
        } catch (error) {
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "回答生成に失敗しました",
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

        // ラリーモード時のターン検証
        if (input.turnNumber > 1) {
          const existingTurns = await getConversationsBySessionId(sessionId);
          const maxTurn = Math.max(
            ...existingTurns.map((t) => t.turnNumber),
            0
          );

          // 次のターンが正しいか確認
          if (input.turnNumber !== maxTurn + 1) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: `ターン番号が不正です。前のターンまで完了してください（現在: ${maxTurn}）`,
            });
          }

          // 4ターン上限チェック
          if (input.turnNumber > 4) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "ラリーモードは最大4往復までです",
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
  }),
});

export type AppRouter = typeof appRouter;
