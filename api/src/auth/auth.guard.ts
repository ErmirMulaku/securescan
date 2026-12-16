import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import type { AuthRequest } from './auth.types.js'
import { IS_PUBLIC } from './public.decorator.js'
import { readSessionCookie } from './session-cookie.js'
import { SessionService } from './session.service.js'

// Registered globally: runs before every route in the app
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ])
    if (isPublic) return true

    const request = context.switchToHttp().getRequest<AuthRequest>()
    const token = readSessionCookie(request)
    const auth = token ? await this.sessions.validate(token) : null
    if (!auth) throw new UnauthorizedException('Not signed in')

    request.auth = auth
    return true
  }
}
