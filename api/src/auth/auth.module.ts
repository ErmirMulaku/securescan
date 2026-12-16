import { Module } from '@nestjs/common'
import { APP_GUARD } from '@nestjs/core'
import { AuthController } from './auth.controller.js'
import { AuthGuard } from './auth.guard.js'
import { AuthService } from './auth.service.js'
import { CsrfGuard } from './csrf.guard.js'
import { RolesGuard } from './roles.guard.js'
import { SessionService } from './session.service.js'

@Module({
  controllers: [AuthController],
  providers: [
    AuthService,
    SessionService,
    // Global guards run in this order: who are you (AuthGuard), did our page send this
    // (CsrfGuard), may your role do this (RolesGuard)
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: CsrfGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AuthModule {}
