import { contentRoutes } from "@/lib/server/admin/content-routes";
import { bannerInput, tables } from "@/lib/server/content";

const r = contentRoutes(tables.banners, bannerInput, "banner");
export const POST = r.POST;
