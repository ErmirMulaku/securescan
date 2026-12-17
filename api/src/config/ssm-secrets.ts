import type { GetParametersCommandOutput } from '@aws-sdk/client-ssm'

// The two values that are secret. Everything else is plain configuration (Lambda environment).
export const SSM_SECRET_NAMES = ['DATABASE_URL', 'SESSION_SECRET'] as const
export type SsmSecretName = (typeof SSM_SECRET_NAMES)[number]
export type SsmSecrets = Partial<Record<SsmSecretName, string>>

// What this file needs from the SSM client: one GetParameters call. Tests pass a fake.
export type GetParameters = (input: {
  Names: string[]
  WithDecryption: true
}) => Promise<Pick<GetParametersCommandOutput, 'Parameters' | 'InvalidParameters'>>

// "/securescan/prod/": starts and ends with a slash, path characters only
const PREFIX_PATTERN = /^\/(?:[\w.-]+\/)+$/

// Thrown for every failure. The message names parameters and AWS error types, never a value.
export class SsmSecretsError extends Error {
  override name = 'SsmSecretsError'
}

// When SSM_PARAMETER_PREFIX is set (on AWS Lambda), reads DATABASE_URL and SESSION_SECRET from
// SSM Parameter Store, decrypted, in one call. Without the prefix (local development) it returns
// nothing and the values come from .env as before. The caller merges the result into the
// environment *before* the Zod check, so the same validation covers both sources.
export async function loadSsmSecrets(
  source: Record<string, string | undefined>,
  getParameters?: GetParameters,
): Promise<SsmSecrets> {
  const prefix = source.SSM_PARAMETER_PREFIX
  if (prefix === undefined || prefix === '') return {}
  if (!PREFIX_PATTERN.test(prefix)) {
    throw new SsmSecretsError('SSM_PARAMETER_PREFIX must look like /securescan/prod/')
  }

  const names = SSM_SECRET_NAMES.map((name) => `${prefix}${name}`)
  let output: Awaited<ReturnType<GetParameters>>
  try {
    output = await (getParameters ?? (await awsGetParameters()))({
      Names: names,
      WithDecryption: true,
    })
  } catch (error) {
    // Only the error type (e.g. AccessDeniedException): AWS messages can be long and change
    const type = error instanceof Error ? error.name : 'unknown error'
    throw new SsmSecretsError(`Could not load secrets from SSM Parameter Store (${type})`)
  }

  // GetParameters does not fail for missing names: it lists them separately
  const missing = output.InvalidParameters ?? []
  if (missing.length > 0) {
    throw new SsmSecretsError(`Missing SSM parameters: ${missing.join(', ')}`)
  }

  const secrets: SsmSecrets = {}
  for (const name of SSM_SECRET_NAMES) {
    const value = output.Parameters?.find((parameter) => parameter.Name === `${prefix}${name}`)
    if (!value?.Value) throw new SsmSecretsError(`SSM parameter ${prefix}${name} is empty`)
    secrets[name] = value.Value
  }
  return secrets
}

// The real client, loaded only when needed: local development never loads the AWS SDK.
// Region and credentials come from Lambda's own environment (AWS_REGION and the execution role).
async function awsGetParameters(): Promise<GetParameters> {
  const { GetParametersCommand, SSMClient } = await import('@aws-sdk/client-ssm')
  const client = new SSMClient({})
  return (input) => client.send(new GetParametersCommand(input))
}
