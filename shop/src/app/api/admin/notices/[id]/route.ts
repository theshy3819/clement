import { contentRoutes, noticeQuick } from "@/lib/server/admin/content-routes";
import { noticeInput, tables } from "@/lib/server/content";

const r = contentRoutes(tables.notices, noticeInput, "notice", noticeQuick);
export const PUT = r.PUT;
export const PATCH = r.PATCH;
export const DELETE = r.DELETE;
