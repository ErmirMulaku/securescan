import { BadRequestException, type PipeTransform } from '@nestjs/common'
import type { z } from 'zod'

// Usage: @Body(new ZodValidationPipe(schema)) body: z.infer<typeof schema>
export class ZodValidationPipe<T extends z.ZodType> implements PipeTransform<unknown, z.infer<T>> {
  constructor(private readonly schema: T) {}

  transform(value: unknown): z.infer<T> {
    const result = this.schema.safeParse(value)
    if (!result.success) {
      // Field names and rule messages only: never the submitted values (they may be passwords)
      throw new BadRequestException({
        statusCode: 400,
        message: 'Invalid request body',
        errors: result.error.issues.map((issue) => ({
          field: issue.path.join('.'),
          message: issue.message,
        })),
      })
    }
    return result.data
  }
}
