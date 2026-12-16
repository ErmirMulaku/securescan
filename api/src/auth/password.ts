import { randomBytes } from 'node:crypto'
import * as argon2 from 'argon2'

// argon2id is the current OWASP recommendation: slow and memory-hard, so a stolen hash
// is expensive to brute-force even on GPUs. These are the library defaults, written out.
const HASH_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 65536, // 64 MiB
  timeCost: 3,
  parallelism: 4,
} as const

export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, HASH_OPTIONS)
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password)
  } catch {
    // A malformed hash in the database must not crash the login: treat it as a wrong password
    return false
  }
}

// A hash of a random password nobody knows, made once with the same settings as real hashes
let dummyHash: Promise<string> | undefined

// Used when the email does not exist. It does the same slow work as a real check, so the
// response time does not tell an attacker which emails have an account.
export async function verifyAgainstDummy(password: string): Promise<false> {
  dummyHash ??= hashPassword(randomBytes(32).toString('hex'))
  await verifyPassword(await dummyHash, password)
  return false
}
