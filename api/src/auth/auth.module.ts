import { Module } from '@nestjs/common'
import { APP_GUARD } from '@nestjs/core'
import { ThrottlerModule } from '@nestjs/throttler'
import { AuthController } from './auth.controller.js'
import { AuthGuard } from './auth.guard.js'
import { AuthService } from './auth.service.js'
import { CsrfGuard } from './csrf.guard.js'
import { SessionService } from './session.service.js'

const MINUTE = 60_000
const HOUR = 60 * MINUTE

@Module({
  imports: [
    // Counted per client IP, kept in memory (one Cloud Run instance; phase 7 revisits this).
    // The ThrottlerGuard is only attached to the login and register routes.
    ThrottlerModule.forRoot({
      throttlers: [
        { name: 'login', ttl: MINUTE, limit: 5 },
        { name: 'register', ttl: HOUR, limit: 3 },
      ],
      errorMessage: 'Too many attempts. Try again later.',
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    SessionService,
    // Global guards run in this order: who are you (AuthGuard), then did our page send this (CsrfGuard)
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: CsrfGuard },
  ],
})
export class AuthModule {}
