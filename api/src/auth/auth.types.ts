import type { Request } from 'express'
import type { Role } from '../generated/prisma/client.js'

// What the API ever sends about a user: never the password hash
export interface PublicUser {
  id: string
  email: string
  role: Role
}

export interface AuthContext {
  user: PublicUser
  session: { id: string; csrfToken: string }
}

// The AuthGuard puts the signed-in user here for the rest of the request
export type AuthRequest = Request & { auth?: AuthContext }

export interface MeResponse {
  user: PublicUser
  // Not a secret from our own JavaScript: it is how Vue proves a request came from our page
  csrfToken: string
}

export function toPublicUser(user: PublicUser): PublicUser {
  return { id: user.id, email: user.email, role: user.role }
}
