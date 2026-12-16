import { SetMetadata } from '@nestjs/common'
import type { Role } from '../generated/prisma/client.js'

export const ROLES = 'roles'

// @Roles('ADMIN') on a controller or route: only these roles may call it (checked by RolesGuard)
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles)
