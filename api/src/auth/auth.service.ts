import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common'
import { Prisma } from '../generated/prisma/client.js'
import { PrismaService } from '../prisma/prisma.service.js'
import type { PublicUser } from './auth.types.js'
import { toPublicUser } from './auth.types.js'
import { hashPassword, verifyAgainstDummy, verifyPassword } from './password.js'
import { SessionService } from './session.service.js'

// One message for "no such email" and "wrong password", so the answer reveals neither
export const WRONG_CREDENTIALS = 'Email or password is wrong'

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionService,
  ) {}

  async register(email: string, password: string): Promise<PublicUser> {
    try {
      const user = await this.prisma.user.create({
        // The role is fixed here, never taken from the request body
        data: { email, passwordHash: await hashPassword(password), role: 'MEMBER' },
      })
      return toPublicUser(user)
    } catch (error) {
      // P2002 = unique constraint: the email already has an account
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('This email cannot be used')
      }
      throw error
    }
  }

  async login(
    email: string,
    password: string,
    previousToken: string | undefined,
  ): Promise<{ user: PublicUser; token: string; csrfToken: string }> {
    const user = await this.prisma.user.findUnique({ where: { email } })

    const passwordOk = user
      ? await verifyPassword(user.passwordHash, password)
      : await verifyAgainstDummy(password)
    if (!user || !passwordOk) throw new UnauthorizedException(WRONG_CREDENTIALS)

    // Session fixation: if the browser already carried a session id (maybe one an attacker
    // planted), it is thrown away. The signed-in session always gets a brand-new token.
    if (previousToken) await this.sessions.deleteByToken(previousToken)
    const { token, csrfToken } = await this.sessions.create(user.id)

    return { user: toPublicUser(user), token, csrfToken }
  }
}
