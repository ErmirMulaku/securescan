import type { AuthContext } from './auth.types.js'

// The filter every ":id" lookup adds next to the id. Members and viewers only ever match their
// own rows; admins may open anyone's. Used as: findFirst({ where: { id, ...visibleTo(auth) } })
export function visibleTo(auth: AuthContext): { userId?: string } {
  return auth.user.role === 'ADMIN' ? {} : { userId: auth.user.id }
}
