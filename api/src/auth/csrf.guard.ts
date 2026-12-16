import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common'
import type { AuthRequest } from './auth.types.js'
import { tokensMatch } from './session-token.js'

// Methods that only read. Everything else (POST, PUT, PATCH, DELETE, …) changes something.
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

// Registered globally, after the AuthGuard. SameSite=Lax already stops most cross-site requests;
// this is the second lock: another site can make the browser send our cookie in some cases
// (old browsers, a sibling subdomain), but it can never read the CSRF token to put in the header.
@Injectable()
export class CsrfGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthRequest>()
    // No session (public routes like login) means nothing to protect yet
    if (SAFE_METHODS.has(request.method) || !request.auth) return true

    const header = request.get('x-csrf-token')
    if (header === undefined || !tokensMatch(header, request.auth.session.csrfToken)) {
      throw new ForbiddenException('Missing or wrong CSRF token')
    }
    return true
  }
}
