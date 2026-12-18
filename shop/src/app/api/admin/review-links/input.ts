import { z } from "zod";

export const linkInput = z.object({
  name: z.string().trim().max(60).default(""),
  categoryId: z.string().min(1).nullable().default(null),
  productIds: z.array(z.coerce.number().int().positive()).max(500).default([]),
  active: z.boolean().default(true),
});
