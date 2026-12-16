import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common'
import type { Request, Response } from 'express'
import { AuditLogService } from '../audit-log/audit-log.service.js'
import { ClientIp } from '../common/client-ip.decorator.js'
import { ENV, type Env } from '../config/env.js'
import { RateLimit } from '../common/rate-limit.js'
import { ZodValidationPipe } from '../common/zod-validation.pipe.js'
import { type LoginBody, loginSchema, type RegisterBody, registerSchema } from './auth.schemas.js'
import { AuthService } from './auth.service.js'
import type { AuthContext, MeResponse, PublicUser } from './auth.types.js'
import { CurrentAuth } from './current-auth.decorator.js'
import { Public } from './public.decorator.js'
import { readSessionCookie, sessionCookieOptions } from './session-cookie.js'
import { SessionService } from './session.service.js'
import { SESSION_COOKIE } from './session-token.js'

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
    private readonly auditLog: AuditLogService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  // 3 per hour per IP (see common/rate-limit.ts)
  @Public()
  @Post('register')
  @RateLimit('register')
  async register(
    @Body(new ZodValidationPipe(registerSchema)) body: RegisterBody,
    @ClientIp() ip: string | null,
  ): Promise<PublicUser> {
    const user = await this.auth.register(body.email, body.password)
    await this.auditLog.record('REGISTER', { actorId: user.id, ip }, { email: user.email })
    return user
  }

  // 5 per minute per IP (see common/rate-limit.ts)
  @Public()
  @Post('login')
  @HttpCode(200)
  @RateLimit('login')
  async login(
    @Body(new ZodValidationPipe(loginSchema)) body: LoginBody,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @ClientIp() ip: string | null,
  ): Promise<MeResponse> {
    let result
    try {
      result = await this.auth.login(body.email, body.password, readSessionCookie(request))
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        // The typed email (already validated and lower-cased), never the password
        await this.auditLog.record('LOGIN_FAILURE', { ip }, { email: body.email })
      }
      throw error
    }
    const { user, token, csrfToken } = result
    await this.auditLog.record('LOGIN_SUCCESS', { actorId: user.id, ip }, {})
    response.cookie(SESSION_COOKIE, token, sessionCookieOptions(this.env))
    return { user, csrfToken }
  }

  @Get('me')
  me(@CurrentAuth() auth: AuthContext): MeResponse {
    return { user: auth.user, csrfToken: auth.session.csrfToken }
  }

  // Not @Public: needs a session, so the CsrfGuard checks X-CSRF-Token too
  @Post('logout')
  @HttpCode(204)
  async logout(
    @CurrentAuth() auth: AuthContext,
    @Res({ passthrough: true }) response: Response,
    @ClientIp() ip: string | null,
  ): Promise<void> {
    // Deleting the row is what matters: the old cookie value is now useless everywhere
    await this.sessions.deleteById(auth.session.id)
    const { maxAge: _maxAge, ...options } = sessionCookieOptions(this.env)
    response.clearCookie(SESSION_COOKIE, options)
    await this.auditLog.record('LOGOUT', { actorId: auth.user.id, ip }, {})
  }
}
