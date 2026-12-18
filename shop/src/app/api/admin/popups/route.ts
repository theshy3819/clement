import { contentRoutes } from "@/lib/server/admin/content-routes";
import { popupInput, tables } from "@/lib/server/content";

const r = contentRoutes(tables.popups, popupInput, "popup");
export const POST = r.POST;
