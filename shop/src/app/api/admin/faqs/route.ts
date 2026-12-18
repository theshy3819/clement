import { contentRoutes } from "@/lib/server/admin/content-routes";
import { faqInput, tables } from "@/lib/server/content";

const r = contentRoutes(tables.faqs, faqInput, "faq");
export const POST = r.POST;