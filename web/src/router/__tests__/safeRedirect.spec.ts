import { describe, expect, it } from 'vitest'
import { safeRedirect } from '../safeRedirect'

describe('safeRedirect', () => {
  it.each(['/', '/audits', '/scans/demo-1', '/scans/new?from=dashboard#top'])(
    'keeps the in-app path %s',
    (path) => {
      expect(safeRedirect(path)).toBe(path)
    },
  )

  it.each([
    ['an absolute URL', 'https://evil.example'],
    ['an http URL', 'http://evil.example/login'],
    ['a protocol-relative URL', '//evil.example'],
    ['the backslash trick', '/\\evil.example'],
    ['a tab hidden between the slashes', '/\t/evil.example'],
    ['a newline hidden between the slashes', '/\n/evil.example'],
    ['a javascript: URL', 'javascript:alert(1)'],
    ['a data: URL', 'data:text/html,<script>alert(1)</script>'],
    ['a path without a leading slash', 'evil.example'],
    ['an empty string', ''],
  ])('sends %s to /', (_label, value) => {
    expect(safeRedirect(value)).toBe('/')
  })

  it.each([
    ['missing', undefined],
    ['null', null],
    ['repeated (?redirect=a&redirect=b gives an array)', ['/audits', 'https://evil.example']],
  ])('sends a value that is %s to /', (_label, value) => {
    expect(safeRedirect(value)).toBe('/')
  })
})
