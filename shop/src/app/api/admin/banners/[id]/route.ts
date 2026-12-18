import { contentRoutes } from "@/lib/server/admin/content-routes";
import { bannerInput, tables } from "@/lib/server/content";

const r = contentRoutes(tables.banners, bannerInput, "banner");
export const PUT = r.PUT;
export const PATCH = r.PATCH;
export const DELETE = r.DELETE;
