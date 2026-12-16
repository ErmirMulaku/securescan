import { z } from 'zod'

// Only the shape is checked here. Whether the address is allowed is the SSRF guard's job.
export const createScanSchema = z.strictObject({
  url: z.string().trim().min(1, 'Enter a URL').max(2048, 'The URL is too long'),
})

export const listScansSchema = z.strictObject({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(10),
})

export type CreateScanBody = z.infer<typeof createScanSchema>
export type ListScansQuery = z.infer<typeof listScansSchema>
