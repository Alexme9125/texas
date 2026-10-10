import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes, randomUUID, randomInt } from "node:crypto";
import type { UserView } from "../shared/types.js";

const hash = (secret: string) =>
  createHash("sha256").update(secret).digest("hex");

export class Store {
  private db: DatabaseSync;
  constructor(filename: string) {
    this.db = new DatabaseSync(filename);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS profiles (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, tokens INTEGER NOT NULL CHECK(tokens >= 0),
        base INTEGER NOT NULL CHECK(base IN (100,1000,10000)));
      CREATE TABLE IF NOT EXISTS sessions (
        hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES profiles(id), created_at INTEGER NOT NULL);`);
  }
  user(id: string): UserView {
    const row = this.db
      .prepare("SELECT id,name,tokens,base FROM profiles WHERE id=?")
      .get(id);
    if (!row) throw new Error("账号不存在，请刷新页面");
    return {
      id: String(row.id),
      name: String(row.name),
      tokens: Number(row.tokens),
      base: Number(row.base),
    };
  }
  session(secret: string | undefined): UserView | null {
    if (!secret || !/^[a-f0-9]{64}$/.test(secret)) return null;
    const row = this.db
      .prepare("SELECT user_id FROM sessions WHERE hash=?")
      .get(hash(secret));
    return row ? this.user(String(row.user_id)) : null;
  }
  createSession(): { user: UserView; secret: string } {
    const secret = randomBytes(32).toString("hex");
    const user = {
      id: randomUUID(),
      name: `牌友${randomInt(1000, 10000)}`,
      tokens: 10000,
      base: 100,
    };
    this.transaction(() => {
      this.db
        .prepare("INSERT INTO profiles VALUES (?,?,?,?)")
        .run(user.id, user.name, user.tokens, user.base);
      this.db
        .prepare("INSERT INTO sessions VALUES (?,?,?)")
        .run(hash(secret), user.id, Date.now());
    });
    return { user, secret };
  }
  profile(id: string, changes: { name?: string; base?: number }): UserView {
    const old = this.user(id);
    this.db
      .prepare("UPDATE profiles SET name=?,base=? WHERE id=?")
      .run(changes.name ?? old.name, changes.base ?? old.base, id);
    return this.user(id);
  }
  reset(id: string): UserView {
    this.db.prepare("UPDATE profiles SET tokens=base*100 WHERE id=?").run(id);
    return this.user(id);
  }
  settle(balances: { id: string; tokens: number }[]): void {
    for (const balance of balances) {
      if (!Number.isSafeInteger(balance.tokens) || balance.tokens < 0)
        throw new Error("筹码结算异常");
    }
    this.transaction(() => {
      const update = this.db.prepare("UPDATE profiles SET tokens=? WHERE id=?");
      for (const balance of balances) {
        if (update.run(balance.tokens, balance.id).changes !== 1)
          throw new Error("账号结算异常");
      }
    });
  }
  grant(id: string, amount: number): UserView {
    this.transaction(() => {
      if (this.user(id).tokens !== 0) throw new Error("还有筹码时不能领取救济");
      this.db
        .prepare("UPDATE profiles SET tokens=tokens+? WHERE id=?")
        .run(amount, id);
    });
    return this.user(id);
  }
  private transaction<T>(fn: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
  close(): void {
    this.db.close();
  }
}
