import { UnauthorizedException } from '@nestjs/common'
import type { PrismaService } from '../prisma/prisma.service.js'
import { AuthService, WRONG_CREDENTIALS } from './auth.service.js'
import { verifyAgainstDummy, verifyPassword } from './password.js'
import type { SessionService } from './session.service.js'

vi.mock('./password.js', () => ({
  hashPassword: vi.fn<(password: string) => Promise<string>>(),
  verifyPassword: vi.fn<(hash: string, password: string) => Promise<boolean>>(),
  verifyAgainstDummy: vi.fn<(password: string) => Promise<false>>().mockResolvedValue(false),
}))

const user = { id: 'u1', email: 'ermir@example.com', passwordHash: '$argon2id$…', role: 'MEMBER' }

function setup(found: typeof user | null) {
  const prisma = {
    user: { findUnique: vi.fn<() => Promise<typeof user | null>>().mockResolvedValue(found) },
  }
  const sessions = {
    create: vi
      .fn<(userId: string) => Promise<{ token: string; csrfToken: string }>>()
      .mockResolvedValue({ token: 't', csrfToken: 'c' }),
    deleteByToken: vi.fn<(token: string) => Promise<void>>(),
  }
  const service = new AuthService(
    prisma as unknown as PrismaService,
    sessions as unknown as SessionService,
  )
  return { service, sessions }
}

describe('AuthService.login', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('for an unknown email, still runs a (dummy) argon2 verify before answering', async () => {
    const { service } = setup(null)
    await expect(service.login('nobody@example.com', 'guess', undefined)).rejects.toThrow(
      new UnauthorizedException(WRONG_CREDENTIALS),
    )
    expect(verifyAgainstDummy).toHaveBeenCalledWith('guess')
    expect(verifyPassword).not.toHaveBeenCalled()
  })

  it('for a wrong password, answers with exactly the same error', async () => {
    vi.mocked(verifyPassword).mockResolvedValue(false)
    const { service, sessions } = setup(user)
    await expect(service.login(user.email, 'wrong', undefined)).rejects.toThrow(
      new UnauthorizedException(WRONG_CREDENTIALS),
    )
    expect(sessions.create).not.toHaveBeenCalled()
  })

  it('on success, deletes the session the browser already had and makes a new one', async () => {
    vi.mocked(verifyPassword).mockResolvedValue(true)
    const { service, sessions } = setup(user)
    const result = await service.login(user.email, 'right', 'old-token')
    expect(sessions.deleteByToken).toHaveBeenCalledWith('old-token')
    expect(sessions.create).toHaveBeenCalledWith('u1')
    expect(result).toEqual({
      user: { id: 'u1', email: user.email, role: 'MEMBER' },
      token: 't',
      csrfToken: 'c',
    })
  })
})
