// 관리자 작업 기록 조회 (대표 전용 화면). 쓰기는 auth.ts 의 audit().
import { and, count, desc, eq, gte, ilike, like, lt, or, type SQL } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { LOG_GROUPS, type LogGroup } from "@/lib/admin-log-labels";

const { adminLogs, adminUsers } = schema;
export const LOG_PAGE_SIZE = 50;

export type LogFilter = { adminId?: number; group?: LogGroup | ""; q?: string; from?: string; to?: string; page?: number };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** 한국 날짜(YYYY-MM-DD)의 0시 */
const kstStart = (day: string) => new Date(`${day}T00:00:00+09:00`);
/** like 검색에서 %·_ 를 글자 그대로 찾게 */
const escapeLike = (v: string) => v.replace(/[\\%_]/g, (c) => `\\${c}`);

export async function listAdminLogs(f: LogFilter) {
  const where: SQL[] = [];
  if (f.adminId) where.push(eq(adminLogs.adminId, f.adminId));
  if (f.group === "export") where.push(or(like(adminLogs.action, "%.export"), eq(adminLogs.action, "export"))!);
  else if (f.group) {
    const g = LOG_GROUPS.find((x) => x.key === f.group);
    if (g?.prefixes.length) where.push(or(...g.prefixes.map((p) => like(adminLogs.action, `${escapeLike(p)}%`)))!);
  }
  const q = f.q?.trim().slice(0, 80);
  if (q) where.push(or(ilike(adminLogs.target, `%${escapeLike(q)}%`), ilike(adminLogs.action, `%${escapeLike(q)}%`))!);
  if (f.from && DAY.test(f.from) && !Number.isNaN(kstStart(f.from).getTime())) where.push(gte(adminLogs.createdAt, kstStart(f.from)));
  if (f.to && DAY.test(f.to) && !Number.isNaN(kstStart(f.to).getTime())) where.push(lt(adminLogs.createdAt, new Date(kstStart(f.to).getTime() + 86_400_000)));
  const cond = where.length ? and(...where) : undefined;
  const page = Math.min(10_000, Math.max(1, Math.floor(f.page ?? 1) || 1));
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        id: adminLogs.id,
        action: adminLogs.action,
        target: adminLogs.target,
        detail: adminLogs.detail,
        createdAt: adminLogs.createdAt,
        adminId: adminLogs.adminId,
        adminName: adminUsers.name,
        adminEmail: adminUsers.email,
      })
      .from(adminLogs)
      .leftJoin(adminUsers, eq(adminUsers.id, adminLogs.adminId))
      .where(cond)
      .orderBy(desc(adminLogs.createdAt), desc(adminLogs.id))
      .limit(LOG_PAGE_SIZE)
      .offset((page - 1) * LOG_PAGE_SIZE),
    db.select({ total: count() }).from(adminLogs).where(cond),
  ]);
  return { rows, total, page, pages: Math.max(1, Math.ceil(total / LOG_PAGE_SIZE)) };
}

export async function listLogAdmins() {
  return db.select({ id: adminUsers.id, name: adminUsers.name, email: adminUsers.email }).from(adminUsers).orderBy(adminUsers.id);
}
