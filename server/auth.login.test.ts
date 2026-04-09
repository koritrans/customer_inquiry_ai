import { describe, expect, it } from "vitest";
import { appRouter } from "./routers";
import { COOKIE_NAME } from "../shared/const";
import type { TrpcContext } from "./_core/context";

type CookieCall = {
  name: string;
  options: Record<string, unknown>;
};

function createAuthContext(): {
  ctx: TrpcContext;
  cookieCalls: CookieCall[];
} {
  const cookieCalls: CookieCall[] = [];

  const ctx: TrpcContext = {
    user: null,
    req: {
      protocol: "https",
      headers: {},
    } as TrpcContext["req"],
    res: {
      cookie: (name: string, value: string, options: Record<string, unknown>) => {
        cookieCalls.push({ name, options });
      },
      clearCookie: () => {},
    } as unknown as TrpcContext["res"],
  };

  return { ctx, cookieCalls };
}

describe("auth.checkAuth", () => {
  it("accepts correct password and sets authentication cookie", async () => {
    const { ctx, cookieCalls } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.auth.checkAuth({ password: "oppomailAI" });

    expect(result).toEqual({ success: true });
    expect(cookieCalls).toHaveLength(1);
    expect(cookieCalls[0]?.name).toBe(COOKIE_NAME);
  });

  it("rejects incorrect password with UNAUTHORIZED error", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    try {
      await caller.auth.checkAuth({ password: "wrongpassword" });
      expect.fail("Should have thrown an error");
    } catch (error: unknown) {
      expect((error as any).code).toBe("UNAUTHORIZED");
      expect((error as any).message).toContain("パスワード");
    }
  });
});

describe("auth.me", () => {
  it("returns authenticated status", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.auth.me();

    expect(result).toEqual({ authenticated: true });
  });
});

describe("auth.logout", () => {
  it("clears authentication cookie", async () => {
    const { ctx } = createAuthContext();
    const clearedCookies: Array<{ name: string; options: Record<string, unknown> }> = [];
    ctx.res.clearCookie = (name: string, options: Record<string, unknown>) => {
      clearedCookies.push({ name, options });
    };
    const caller = appRouter.createCaller(ctx);

    const result = await caller.auth.logout();

    expect(result).toEqual({ success: true });
    expect(clearedCookies).toHaveLength(1);
    expect(clearedCookies[0]?.name).toBe(COOKIE_NAME);
  });
});
