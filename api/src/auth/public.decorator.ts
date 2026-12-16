import { SetMetadata } from '@nestjs/common'

export const IS_PUBLIC = 'isPublic'

// Every route needs a session unless it is marked @Public(): forgetting a decorator
// gives a 401, never an open endpoint
export const Public = () => SetMetadata(IS_PUBLIC, true)
