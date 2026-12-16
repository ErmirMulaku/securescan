import { z } from 'zod'

// Only the shape is checked here. Whether the address is allowed is the SSRF guard's job.
export const createScanSchema = z.strictObject({
  url: z.string().trim().min(1, 'Enter a URL').max(2048, 'The URL is too long'),
})

export type CreateScanBody = z.infer<typeof createScanSchema>
