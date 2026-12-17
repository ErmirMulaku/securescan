import { type GetParameters, loadSsmSecrets, SsmSecretsError } from './ssm-secrets.js'

const PREFIX = '/securescan/prod/'
const DATABASE_URL = 'postgresql://app:db-pass-123@db.example:5432/securescan?sslmode=require'
const SESSION_SECRET = 'a-session-secret-that-is-at-least-32-characters'

// A fake SSM: answers from a fixed store, like GetParameters does (unknown names → InvalidParameters)
function fakeSsm(store: Record<string, string>) {
  const getParameters = vi.fn<GetParameters>((input) =>
    Promise.resolve({
      Parameters: input.Names.filter((name) => name in store).map((name) => ({
        Name: name,
        Value: store[name],
      })),
      InvalidParameters: input.Names.filter((name) => !(name in store)),
    }),
  )
  return getParameters
}

const fullStore = {
  [`${PREFIX}DATABASE_URL`]: DATABASE_URL,
  [`${PREFIX}SESSION_SECRET`]: SESSION_SECRET,
}

// Every failure message, checked for the secret values
async function failureMessage(promise: Promise<unknown>): Promise<string> {
  const error = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  )
  expect(error).toBeInstanceOf(SsmSecretsError)
  const message = (error as Error).message
  expect(message).not.toContain('db-pass-123')
  expect(message).not.toContain(SESSION_SECRET)
  return message
}

describe('loadSsmSecrets', () => {
  it('without SSM_PARAMETER_PREFIX (local development) returns nothing and never calls AWS', async () => {
    const ssm = fakeSsm(fullStore)
    expect(await loadSsmSecrets({}, ssm)).toEqual({})
    expect(await loadSsmSecrets({ SSM_PARAMETER_PREFIX: '' }, ssm)).toEqual({})
    expect(ssm).not.toHaveBeenCalled()
  })

  it('reads both secrets in one decrypted GetParameters call', async () => {
    const ssm = fakeSsm(fullStore)
    expect(await loadSsmSecrets({ SSM_PARAMETER_PREFIX: PREFIX }, ssm)).toEqual({
      DATABASE_URL,
      SESSION_SECRET,
    })
    expect(ssm).toHaveBeenCalledExactlyOnceWith({
      Names: [`${PREFIX}DATABASE_URL`, `${PREFIX}SESSION_SECRET`],
      WithDecryption: true,
    })
  })

  it.each(['securescan/prod/', '/securescan/prod', '/', '/securescan prod/'])(
    'refuses the prefix %j before calling AWS',
    async (prefix) => {
      const ssm = fakeSsm(fullStore)
      expect(await failureMessage(loadSsmSecrets({ SSM_PARAMETER_PREFIX: prefix }, ssm))).toMatch(
        /SSM_PARAMETER_PREFIX/,
      )
      expect(ssm).not.toHaveBeenCalled()
    },
  )

  it('names a missing parameter, without any value', async () => {
    const ssm = fakeSsm({ [`${PREFIX}DATABASE_URL`]: DATABASE_URL })
    expect(await failureMessage(loadSsmSecrets({ SSM_PARAMETER_PREFIX: PREFIX }, ssm))).toBe(
      'Missing SSM parameters: /securescan/prod/SESSION_SECRET',
    )
  })

  it('refuses an empty value', async () => {
    const ssm = fakeSsm({ ...fullStore, [`${PREFIX}SESSION_SECRET`]: '' })
    expect(await failureMessage(loadSsmSecrets({ SSM_PARAMETER_PREFIX: PREFIX }, ssm))).toBe(
      'SSM parameter /securescan/prod/SESSION_SECRET is empty',
    )
  })

  it('reports only the AWS error type, never the AWS message', async () => {
    const denied = Object.assign(new Error(`not authorized to read ${DATABASE_URL}`), {
      name: 'AccessDeniedException',
    })
    const ssm = vi.fn<GetParameters>(() => Promise.reject(denied))
    expect(await failureMessage(loadSsmSecrets({ SSM_PARAMETER_PREFIX: PREFIX }, ssm))).toBe(
      'Could not load secrets from SSM Parameter Store (AccessDeniedException)',
    )
  })
})
