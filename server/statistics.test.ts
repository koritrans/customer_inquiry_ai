import { describe, expect, it, beforeAll } from "vitest";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";

function createPublicContext(): TrpcContext {
  return {
    user: null,
    req: {
      protocol: "https",
      headers: {},
    } as TrpcContext["req"],
    res: {
      setHeader: () => {},
      clearCookie: () => {},
    } as TrpcContext["res"],
  };
}

describe("inquiry.getStatistics", () => {
  it("returns statistics with totalCount, lastUploadedAt, and todayCount", async () => {
    const ctx = createPublicContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.inquiry.getStatistics();

    expect(result).toHaveProperty("totalCount");
    expect(result).toHaveProperty("lastUploadedAt");
    expect(result).toHaveProperty("todayCount");
    expect(typeof result.totalCount).toBe("number");
    expect(result.totalCount >= 0).toBe(true);
    expect(typeof result.todayCount).toBe("number");
    expect(result.todayCount >= 0).toBe(true);
  });

  it("returns valid statistics structure", async () => {
    const ctx = createPublicContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.inquiry.getStatistics();

    expect(result.totalCount).toBeGreaterThanOrEqual(result.todayCount);
    if (result.lastUploadedAt) {
      expect(result.lastUploadedAt instanceof Date).toBe(true);
    }
  });
});
