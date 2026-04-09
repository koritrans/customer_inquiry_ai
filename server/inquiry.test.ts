import { describe, expect, it } from "vitest";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";
import * as XLSX from "xlsx";

function createContext(): TrpcContext {
  return {
    user: null,
    req: {
      protocol: "https",
      headers: {},
    } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}

describe("inquiry.uploadExcel", () => {
  it("parses Excel file and extracts A and B columns", async () => {
    const ctx = createContext();
    const caller = appRouter.createCaller(ctx);

    // テスト用Excelファイルを作成
    const workbook = XLSX.utils.book_new();
    const worksheet = XLSX.utils.aoa_to_sheet([
      ["商品の配送について", "配送は通常3営業日以内です"],
      ["返品方法を教えてください", "30日以内であれば返品可能です"],
    ]);
    XLSX.utils.book_append_sheet(workbook, worksheet, "Sheet1");
    const buffer = XLSX.write(workbook, { bookType: "xlsx", type: "buffer" });
    const fileBase64 = buffer.toString("base64");

    const result = await caller.inquiry.uploadExcel({
      fileBase64,
      fileName: "test.xlsx",
      mode: "add",
    });

    expect(result.success).toBe(true);
    expect(result.count).toBe(2);
  });

  it("rejects empty Excel file", async () => {
    const ctx = createContext();
    const caller = appRouter.createCaller(ctx);

    const workbook = XLSX.utils.book_new();
    const worksheet = XLSX.utils.aoa_to_sheet([]);
    XLSX.utils.book_append_sheet(workbook, worksheet, "Sheet1");
    const buffer = XLSX.write(workbook, { bookType: "xlsx", type: "buffer" });
    const fileBase64 = buffer.toString("base64");

    try {
      await caller.inquiry.uploadExcel({
        fileBase64,
        fileName: "empty.xlsx",
        mode: "add",
      });
      expect.fail("Should have thrown an error");
    } catch (error: unknown) {
      expect((error as any).code).toBe("INTERNAL_SERVER_ERROR");
    }
  });
});

describe("inquiry.saveConversation", () => {
  it("saves single turn conversation", async () => {
    const ctx = createContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.inquiry.saveConversation({
      turnNumber: 1,
      userInquiry: "配送について教えてください",
      aiResponse: "配送は3営業日以内です",
    });

    expect(result.success).toBe(true);
    expect(result.sessionId).toBeTruthy();
  });

  it("validates turn number sequence in rally mode", async () => {
    const ctx = createContext();
    const caller = appRouter.createCaller(ctx);

    // ターン1を保存
    const turn1 = await caller.inquiry.saveConversation({
      turnNumber: 1,
      userInquiry: "配送について",
      aiResponse: "配送は3営業日以内です",
    });

    // ターン2を保存
    await caller.inquiry.saveConversation({
      sessionId: turn1.sessionId,
      turnNumber: 2,
      userInquiry: "返品について",
      aiResponse: "30日以内であれば返品可能です",
    });

    // ターン2を再度保存しようとする（重複）
    try {
      await caller.inquiry.saveConversation({
        sessionId: turn1.sessionId,
        turnNumber: 2,
        userInquiry: "返品について2",
        aiResponse: "30日以内であれば返品可能です2",
      });
      expect.fail("Should have thrown an error");
    } catch (error: unknown) {
      expect((error as any).code).toBe("BAD_REQUEST");
      expect((error as any).message).toContain("ターン");
    }
  });

  it("enforces maximum 4 turns in rally mode", async () => {
    const ctx = createContext();
    const caller = appRouter.createCaller(ctx);

    // ターン1を保存
    const turn1 = await caller.inquiry.saveConversation({
      turnNumber: 1,
      userInquiry: "質問1",
      aiResponse: "回答1",
    });

    // ターン2～4を保存
    for (let i = 2; i <= 4; i++) {
      await caller.inquiry.saveConversation({
        sessionId: turn1.sessionId,
        turnNumber: i,
        userInquiry: `質問${i}`,
        aiResponse: `回答${i}`,
      });
    }

    // ターン5を保存しようとする（上限超過）
    try {
      await caller.inquiry.saveConversation({
        sessionId: turn1.sessionId,
        turnNumber: 5,
        userInquiry: "質問5",
        aiResponse: "回答5",
      });
      expect.fail("Should have thrown an error");
    } catch (error: unknown) {
      // Zodバリデーションエラーが返される
      expect((error as any).code).toBe("BAD_REQUEST");
    }
  });
});

describe("inquiry.getConversation", () => {
  it("retrieves conversation history by session ID", async () => {
    const ctx = createContext();
    const caller = appRouter.createCaller(ctx);

    // 複数ターンを保存
    const turn1 = await caller.inquiry.saveConversation({
      turnNumber: 1,
      userInquiry: "配送について",
      aiResponse: "配送は3営業日以内です",
    });

    await caller.inquiry.saveConversation({
      sessionId: turn1.sessionId,
      turnNumber: 2,
      userInquiry: "返品について",
      aiResponse: "30日以内であれば返品可能です",
    });

    // 会話履歴を取得
    const history = await caller.inquiry.getConversation({
      sessionId: turn1.sessionId,
    });

    expect(history).toHaveLength(2);
    expect(history[0]?.turnNumber).toBe(1);
    expect(history[1]?.turnNumber).toBe(2);
  });
});
