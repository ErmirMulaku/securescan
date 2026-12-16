import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import type { Role } from '../generated/prisma/client.js'
import type { AuthRequest } from './auth.types.js'
import { ROLES } from './roles.decorator.js'

// Registered globally, after the AuthGuard. The role it checks is read from the database on
// every request (SessionService.validate loads the user), so a demotion takes effect on the very
// next request, not at the next login.
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const allowed = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES, [
      context.getHandler(),
      context.getClass(),
    ])
    // No @Roles(): any signed-in user (the AuthGuard already checked the session)
    if (!allowed) return true

    const role = context.switchToHttp().getRequest<AuthRequest>().auth?.user.role
    if (!role || !allowed.includes(role)) {
      throw new ForbiddenException('You do not have access to this')
    }
    return true
  }
}
