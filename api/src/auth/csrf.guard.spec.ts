import { ForbiddenException, type ExecutionContext } from '@nestjs/common'
import type { AuthContext } from './auth.types.js'
import { CsrfGuard } from './csrf.guard.js'

const auth: AuthContext = {
  user: { id: 'u1', email: 'a@b.co', role: 'MEMBER' },
  session: { id: 's1', csrfToken: 'the-right-token' },
}

function contextFor(method: string, header: string | undefined, signedIn = true): ExecutionContext {
  const request = {
    method,
    auth: signedIn ? auth : undefined,
    get: (name: string) => (name.toLowerCase() === 'x-csrf-token' ? header : undefined),
  }
  return { switchToHttp: () => ({ getRequest: () => request }) } as unknown as ExecutionContext
}

describe('CsrfGuard', () => {
  const guard = new CsrfGuard()

  it.each(['GET', 'HEAD', 'OPTIONS'])(
    'lets %s through without a token (it only reads)',
    (method) => {
      expect(guard.canActivate(contextFor(method, undefined))).toBe(true)
    },
  )

  it('lets a POST without a session through (public routes like login)', () => {
    expect(guard.canActivate(contextFor('POST', undefined, false))).toBe(true)
  })

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
    'blocks a signed-in %s without the header',
    (method) => {
      expect(() => guard.canActivate(contextFor(method, undefined))).toThrow(ForbiddenException)
    },
  )

  it('blocks a wrong or truncated token', () => {
    expect(() => guard.canActivate(contextFor('POST', 'the-wrong-token'))).toThrow(
      ForbiddenException,
    )
    expect(() => guard.canActivate(contextFor('POST', 'the-right'))).toThrow(ForbiddenException)
  })

  it('allows the right token', () => {
    expect(guard.canActivate(contextFor('POST', 'the-right-token'))).toBe(true)
  })
})
