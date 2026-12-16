import { urlForLog } from './audit-log.service.js'

describe('urlForLog', () => {
  it.each([
    ['https://example.com/a/b?token=secret#access_token=xyz', 'https://example.com/a/b'],
    ['http://user:hunter2@10.0.0.1:8080/admin', 'http://10.0.0.1:8080/admin'],
    ['https://example.com', 'https://example.com/'],
  ])('%s → %s (no credentials, query or fragment)', (raw, logged) => {
    expect(urlForLog(raw)).toBe(logged)
  })

  it('keeps nothing of input that is not a URL (it could be anything the user pasted)', () => {
    expect(urlForLog('my password is hunter2')).toBe('(not a URL)')
  })

  it('cuts very long URLs to 500 characters', () => {
    expect(urlForLog(`https://example.com/${'a'.repeat(2000)}`)).toHaveLength(500)
  })
})
