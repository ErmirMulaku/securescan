import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res, UseGuards } from '@nestjs/common'
import { SkipThrottle, ThrottlerGuard } from '@nestjs/throttler'
import type { Request, Response } from 'express'
import { ENV, type Env } from '../config/env.js'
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
    @Inject(ENV) private readonly env: Env,
  ) {}

  // 3 per hour per IP (the "register" limit in AuthModule)
  @Public()
  @Post('register')
  @UseGuards(ThrottlerGuard)
  @SkipThrottle({ login: true })
  register(@Body(new ZodValidationPipe(registerSchema)) body: RegisterBody): Promise<PublicUser> {
    return this.auth.register(body.email, body.password)
  }

  // 5 per minute per IP (the "login" limit in AuthModule)
  @Public()
  @Post('login')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  @SkipThrottle({ register: true })
  async login(
    @Body(new ZodValidationPipe(loginSchema)) body: LoginBody,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<MeResponse> {
    const { user, token, csrfToken } = await this.auth.login(
      body.email,
      body.password,
      readSessionCookie(request),
    )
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
  ): Promise<void> {
    // Deleting the row is what matters: the old cookie value is now useless everywhere
    await this.sessions.deleteById(auth.session.id)
    const { maxAge: _maxAge, ...options } = sessionCookieOptions(this.env)
    response.clearCookie(SESSION_COOKIE, options)
  }
}
