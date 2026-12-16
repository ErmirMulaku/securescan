import { ForbiddenException, type ExecutionContext } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import type { Role } from '../generated/prisma/client.js'
import { RolesGuard } from './roles.guard.js'

function contextFor(role: Role | undefined): ExecutionContext {
  const request = { auth: role ? { user: { id: 'u1', email: 'a@b.co', role } } : undefined }
  return {
    getHandler: () => () => {},
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext
}

function guardWith(allowed: Role[] | undefined) {
  const reflector = new Reflector()
  vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue(allowed)
  return new RolesGuard(reflector)
}

describe('RolesGuard', () => {
  it('lets any signed-in user through when the route has no @Roles()', () => {
    expect(guardWith(undefined).canActivate(contextFor('VIEWER'))).toBe(true)
  })

  it('lets an allowed role through', () => {
    expect(guardWith(['ADMIN']).canActivate(contextFor('ADMIN'))).toBe(true)
    expect(guardWith(['ADMIN', 'MEMBER']).canActivate(contextFor('MEMBER'))).toBe(true)
  })

  it.each(['MEMBER', 'VIEWER'] as const)('refuses %s on an admin-only route with 403', (role) => {
    expect(() => guardWith(['ADMIN']).canActivate(contextFor(role))).toThrow(ForbiddenException)
  })

  it('refuses when there is no signed-in user at all', () => {
    expect(() => guardWith(['ADMIN']).canActivate(contextFor(undefined))).toThrow(
      ForbiddenException,
    )
  })
})
