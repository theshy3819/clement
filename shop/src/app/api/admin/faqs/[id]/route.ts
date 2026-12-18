import { contentRoutes } from "@/lib/server/admin/content-routes";
import { faqInput, tables } from "@/lib/server/content";

const r = contentRoutes(tables.faqs, faqInput, "faq");
export const PUT = r.PUT;
export const PATCH = r.PATCH;
export const DELETE = r.DELETE;