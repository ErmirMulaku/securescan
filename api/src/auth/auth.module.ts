import { Module } from '@nestjs/common'
import { APP_GUARD } from '@nestjs/core'
import { AuthController } from './auth.controller.js'
import { AuthGuard } from './auth.guard.js'
import { AuthService } from './auth.service.js'
import { CsrfGuard } from './csrf.guard.js'
import { SessionService } from './session.service.js'

@Module({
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
