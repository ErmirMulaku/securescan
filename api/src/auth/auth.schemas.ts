import { z } from 'zod'

// Lower-cased before validating, so "Ermir@Example.com" and "ermir@example.com" are one account
const email = z.string().trim().toLowerCase().max(254).pipe(z.email('Enter a valid email'))

// The upper limit bounds the hashing work one request can cause
const MAX_PASSWORD_LENGTH = 256

// strictObject: unknown fields (e.g. "role": "ADMIN") are rejected, not silently ignored
export const registerSchema = z.strictObject({
  email,
  password: z
    .string()
    .min(12, 'Password must be at least 12 characters')
    .max(MAX_PASSWORD_LENGTH, `Password must be at most ${MAX_PASSWORD_LENGTH} characters`),
})

// No length rule on login beyond "not empty": the answer for any wrong password must be the same 401
export const loginSchema = z.strictObject({
  email,
  password: z.string().min(1, 'Enter your password').max(MAX_PASSWORD_LENGTH),
})

export type RegisterBody = z.infer<typeof registerSchema>
export type LoginBody = z.infer<typeof loginSchema>
