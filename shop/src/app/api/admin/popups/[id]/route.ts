import { contentRoutes } from "@/lib/server/admin/content-routes";
import { popupInput, tables } from "@/lib/server/content";

const r = contentRoutes(tables.popups, popupInput, "popup");
export const PUT = r.PUT;
export const PATCH = r.PATCH;
export const DELETE = r.DELETE;
