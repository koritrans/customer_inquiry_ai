import { describe, expect, it } from "vitest";
import { appRouter } from "./routers";
import { COOKIE_NAME } from "../shared/const";
import type { TrpcContext } from "./_core/context";

type SetHeaderCall = {
  name: string;
  value: string;
};

function createAuthContext(): {
  ctx: TrpcContext;
  setHeaderCalls: SetHeaderCall[];
} {
  const setHeaderCalls: SetHeaderCall[] = [];

  const ctx: TrpcContext = {
    user: null,
    req: {
      protocol: "https",
      headers: {},
    } as TrpcContext["req"],
    res: {
      setHeader: (name: string, value: string) => {
        setHeaderCalls.push({ name, value });
      },
      clearCookie: () => {},
    } as unknown as TrpcContext["res"],
  };

  return { ctx, setHeaderCalls };
}

describe("auth.login", () => {
  it("accepts correct password and sets authentication cookie", async () => {
    const { ctx, setHeaderCalls } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.auth.login({ password: "oppomailAI" });

    expect(result).toEqual({ success: true });
    expect(setHeaderCalls).toHaveLength(1);
    expect(setHeaderCalls[0]?.name).toBe("set-cookie");
    expect(setHeaderCalls[0]?.value).toContain(`${COOKIE_NAME}=authenticated`);
    expect(setHeaderCalls[0]?.value).toContain("HttpOnly");
    expect(setHeaderCalls[0]?.value).toContain("Secure");
    expect(setHeaderCalls[0]?.value).toContain("SameSite=none");
  });

  it("rejects incorrect password with UNAUTHORIZED error", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    try {
      await caller.auth.login({ password: "wrongpassword" });
      expect.fail("Should have thrown an error");
    } catch (error: unknown) {
      expect((error as any).code).toBe("UNAUTHORIZED");
      expect((error as any).message).toContain("パスワード");
    }
  });
});

describe("auth.checkAuth", () => {
  it("returns false when no authentication cookie present", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.auth.checkAuth();

    expect(result).toEqual({ isAuthenticated: false });
  });

  it("returns true when authentication cookie is present", async () => {
    const { ctx } = createAuthContext();
    ctx.req.headers.cookie = `${COOKIE_NAME}=authenticated; Path=/`;
    const caller = appRouter.createCaller(ctx);

    const result = await caller.auth.checkAuth();

    expect(result).toEqual({ isAuthenticated: true });
  });

  it("returns true with multiple cookies including authentication", async () => {
    const { ctx } = createAuthContext();
    ctx.req.headers.cookie = `other=value; ${COOKIE_NAME}=authenticated; another=test`;
    const caller = appRouter.createCaller(ctx);

    const result = await caller.auth.checkAuth();

    expect(result).toEqual({ isAuthenticated: true });
  });
});
