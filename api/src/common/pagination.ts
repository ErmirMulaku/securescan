import { z } from 'zod'

// ?page=2&pageSize=20 on every list endpoint
export const pageQuerySchema = z.strictObject({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(10),
})

export type PageQuery = z.infer<typeof pageQuerySchema>
