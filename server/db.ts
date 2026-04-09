import { eq, desc } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import { InsertUser, users, inquiryExamples, conversations } from "../drizzle/schema";
import { ENV } from './_core/env';

let _db: ReturnType<typeof drizzle> | null = null;

// Lazily create the drizzle instance so local tooling can run without a DB.
export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = drizzle(process.env.DATABASE_URL);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) {
    throw new Error("User openId is required for upsert");
  }

  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot upsert user: database not available");
    return;
  }

  try {
    const values: InsertUser = {
      openId: user.openId,
    };
    const updateSet: Record<string, unknown> = {};

    const textFields = ["name", "email", "loginMethod"] as const;
    type TextField = (typeof textFields)[number];

    const assignNullable = (field: TextField) => {
      const value = user[field];
      if (value === undefined) return;
      const normalized = value ?? null;
      values[field] = normalized;
      updateSet[field] = normalized;
    };

    textFields.forEach(assignNullable);

    if (user.lastSignedIn !== undefined) {
      values.lastSignedIn = user.lastSignedIn;
      updateSet.lastSignedIn = user.lastSignedIn;
    }
    if (user.role !== undefined) {
      values.role = user.role;
      updateSet.role = user.role;
    } else if (user.openId === ENV.ownerOpenId) {
      values.role = 'admin';
      updateSet.role = 'admin';
    }

    if (!values.lastSignedIn) {
      values.lastSignedIn = new Date();
    }

    if (Object.keys(updateSet).length === 0) {
      updateSet.lastSignedIn = new Date();
    }

    await db.insert(users).values(values).onDuplicateKeyUpdate({
      set: updateSet,
    });
  } catch (error) {
    console.error("[Database] Failed to upsert user:", error);
    throw error;
  }
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot get user: database not available");
    return undefined;
  }

  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);

  return result.length > 0 ? result[0] : undefined;
}

/**
 * Inquiry Examples操作
 */
export async function getAllInquiryExamples() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(inquiryExamples).orderBy(inquiryExamples.createdAt);
}

export async function insertInquiryExample(inquiry: string, answer: string) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db.insert(inquiryExamples).values({ inquiry, answer });
}

/**
 * Conversations操作
 */
export async function getConversationsBySessionId(sessionId: string) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(conversations)
    .where(eq(conversations.sessionId, sessionId))
    .orderBy(conversations.turnNumber);
}

export async function insertConversation(
  sessionId: string,
  turnNumber: number,
  userInquiry: string,
  aiResponse: string
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db.insert(conversations).values({
    sessionId,
    turnNumber,
    userInquiry,
    aiResponse,
  });
}


/**
 * 統計情報取得
 */
export async function getStatistics() {
  const db = await getDb();
  if (!db) {
    return {
      totalCount: 0,
      lastUploadedAt: null,
      todayCount: 0,
    };
  }

  try {
    // 全件数
    const allExamples = await db.select().from(inquiryExamples);
    const totalCount = allExamples.length;

    // 最終取り込み日時（最新レコード）
    const lastExample = await db
      .select()
      .from(inquiryExamples)
      .orderBy(desc(inquiryExamples.createdAt))
      .limit(1);
    
    let lastUploadedAt: Date | null = null;
    if (lastExample.length > 0) {
      lastUploadedAt = lastExample[0].createdAt;
    }

    // 本日の取り込み件数
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayExamples = allExamples.filter(
      (ex) => ex.createdAt >= today
    );
    const todayCount = todayExamples.length;

    return {
      totalCount,
      lastUploadedAt,
      todayCount,
    };
  } catch (error) {
    console.error("[Database] Failed to get statistics:", error);
    return {
      totalCount: 0,
      lastUploadedAt: null,
      todayCount: 0,
    };
  }
}

/**
 * 既存データをすべて削除（置き換えモード用）
 */
export async function deleteAllInquiryExamples() {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db.delete(inquiryExamples);
}

/**
 * 重複を削除（同じinquiryとanswerの組み合わせを1件だけ保持）
 */
export async function deduplicateInquiryExamples() {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  
  // 全データを取得
  const allExamples = await db.select().from(inquiryExamples);
  
  // inquiry + answerの組み合わせでグループ化し、最初のIDだけを保持
  const seenKeys = new Set<string>();
  const idsToDelete: number[] = [];
  
  for (const example of allExamples) {
    const key = `${example.inquiry}|${example.answer}`;
    if (seenKeys.has(key)) {
      idsToDelete.push(example.id);
    } else {
      seenKeys.add(key);
    }
  }
  
  // 重複IDを削除
  if (idsToDelete.length > 0) {
    for (const id of idsToDelete) {
      await db.delete(inquiryExamples).where(eq(inquiryExamples.id, id));
    }
  }
  
  return { deletedCount: idsToDelete.length };
}
