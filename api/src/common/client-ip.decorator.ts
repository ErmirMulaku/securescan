import { createParamDecorator, type ExecutionContext } from '@nestjs/common'
import type { Request } from 'express'

// The caller's IP address for the audit log (behind a proxy this needs `trust proxy`, phase 6)
export const ClientIp = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string | null =>
    ctx.switchToHttp().getRequest<Request>().ip ?? null,
)
