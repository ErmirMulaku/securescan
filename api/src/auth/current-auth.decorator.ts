import { createParamDecorator, type ExecutionContext } from '@nestjs/common'
import type { AuthContext, AuthRequest } from './auth.types.js'

// @CurrentAuth() auth: AuthContext — only on routes behind the AuthGuard
export const CurrentAuth = createParamDecorator((_data: unknown, ctx: ExecutionContext) => {
  const auth = ctx.switchToHttp().getRequest<AuthRequest>().auth
  if (!auth) throw new Error('CurrentAuth used on a route without the AuthGuard')
  return auth satisfies AuthContext
})
