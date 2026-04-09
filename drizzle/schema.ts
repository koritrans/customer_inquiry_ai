import { int, mysqlEnum, mysqlTable, text, timestamp, varchar } from "drizzle-orm/mysql-core";

/**
 * Core user table backing auth flow.
 * Extend this file with additional tables as your product grows.
 * Columns use camelCase to match both database fields and generated types.
 */
export const users = mysqlTable("users", {
  /**
   * Surrogate primary key. Auto-incremented numeric value managed by the database.
   * Use this for relations between tables.
   */
  id: int("id").autoincrement().primaryKey(),
  /** Manus OAuth identifier (openId) returned from the OAuth callback. Unique per user. */
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

/**
 * Inquiry Examples Table
 * 取り込まれたExcelデータから生成される問い合わせ例を保持
 * 全ユーザーで共通参照
 */
export const inquiryExamples = mysqlTable("inquiry_examples", {
  id: int("id").autoincrement().primaryKey(),
  /** 問い合わせ内容 */
  inquiry: text("inquiry").notNull(),
  /** 回答内容 */
  answer: text("answer").notNull(),
  /** データ作成日時 */
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  /** データ更新日時 */
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type InquiryExample = typeof inquiryExamples.$inferSelect;
export type InsertInquiryExample = typeof inquiryExamples.$inferInsert;

/**
 * Conversations Table
 * ユーザーとの会話履歴を保持
 * 新規作成モード・ラリーモード両方で使用
 */
export const conversations = mysqlTable("conversations", {
  id: int("id").autoincrement().primaryKey(),
  /** セッションID（同一会話の複数ターンをグループ化） */
  sessionId: varchar("sessionId", { length: 64 }).notNull(),
  /** ターン番号（1～4） */
  turnNumber: int("turnNumber").notNull(),
  /** ユーザーの問い合わせ */
  userInquiry: text("userInquiry").notNull(),
  /** AI生成回答 */
  aiResponse: text("aiResponse").notNull(),
  /** 会話作成日時 */
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  /** 会話更新日時 */
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type Conversation = typeof conversations.$inferSelect;
export type InsertConversation = typeof conversations.$inferInsert;