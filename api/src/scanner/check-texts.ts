// Every sentence a user sees about a check lives here, so wording is easy to review and change.
// `explanation` is keyed by outcome; `fixTip` is shown when the check did not pass.

export type CheckId =
  | 'csp'
  | 'hsts'
  | 'framing'
  | 'content-type-options'
  | 'referrer-policy'
  | 'permissions-policy'
  | 'cookies'
  | 'version-disclosure'

export type CheckStatus = 'pass' | 'warn' | 'fail'

interface CheckText {
  label: string
  explanation: Record<CheckStatus, string>
  fixTip: string
}

export const CHECK_TEXTS: Record<CheckId, CheckText> = {
  csp: {
    label: 'Content-Security-Policy',
    explanation: {
      pass: 'The site tells the browser which scripts may run, which blocks most injected scripts (XSS).',
      warn: 'There is a policy, but it still lets inline or eval-ed scripts run, so injected scripts may work.',
      fail: 'No policy: if an attacker injects a script into a page, the browser will run it.',
    },
    fixTip:
      "Send a Content-Security-Policy with script-src 'self' (plus the hosts you need), and remove 'unsafe-inline' and 'unsafe-eval'.",
  },
  hsts: {
    label: 'Strict-Transport-Security',
    explanation: {
      pass: 'Browsers will only use HTTPS for this site for at least 6 months, even if someone types http://.',
      warn: 'HTTPS is enforced, but for less than 6 months, so the protection runs out quickly.',
      fail: 'Browsers may still connect over plain HTTP first, where an attacker on the network can intercept.',
    },
    fixTip: 'Send Strict-Transport-Security: max-age=31536000; includeSubDomains (over HTTPS).',
  },
  framing: {
    label: 'Framing protection',
    explanation: {
      pass: 'Other sites cannot show this site inside a frame, which stops clickjacking.',
      warn: 'Framing protection is set in a way browsers no longer understand.',
      fail: 'Any site can load this one in an invisible frame and trick users into clicking (clickjacking).',
    },
    fixTip: "Send X-Frame-Options: DENY, or the CSP directive frame-ancestors 'none' (or 'self').",
  },
  'content-type-options': {
    label: 'X-Content-Type-Options',
    explanation: {
      pass: 'Browsers will not guess file types, so an uploaded text file cannot be run as a script.',
      warn: 'The header is present but does not say nosniff.',
      fail: 'Browsers may guess file types, which can turn an innocent-looking file into running code.',
    },
    fixTip: 'Send X-Content-Type-Options: nosniff.',
  },
  'referrer-policy': {
    label: 'Referrer-Policy',
    explanation: {
      pass: 'Links to other sites do not leak full page addresses, which can contain private details.',
      warn: 'The policy is present but unclear.',
      fail: 'Full page addresses (with paths and query strings) can leak to every site this one links to.',
    },
    fixTip: 'Send Referrer-Policy: strict-origin-when-cross-origin (or no-referrer).',
  },
  'permissions-policy': {
    label: 'Permissions-Policy',
    explanation: {
      pass: 'The site limits which browser features (camera, microphone, location) pages may use.',
      warn: 'The header is present but empty.',
      fail: 'Any script on the site, including third-party ones, may ask for camera, microphone or location.',
    },
    fixTip: 'Send Permissions-Policy, e.g. camera=(), microphone=(), geolocation=().',
  },
  cookies: {
    label: 'Cookie flags',
    explanation: {
      pass: 'Every cookie is HTTPS-only, hidden from JavaScript and limited to same-site requests (or none are set).',
      warn: 'Some cookie flags are missing.',
      fail: 'Some cookies can be read by scripts, sent over HTTP or sent with requests from other sites.',
    },
    fixTip: 'Set every cookie with Secure; HttpOnly; SameSite=Lax (or Strict).',
  },
  'version-disclosure': {
    label: 'Server version',
    explanation: {
      pass: 'The server does not reveal its software version.',
      warn: 'The server reveals its software version, which tells attackers which known bugs to try.',
      fail: 'The server reveals its software version, which tells attackers which known bugs to try.',
    },
    fixTip: 'Hide version numbers in Server and X-Powered-By (e.g. server_tokens off in nginx).',
  },
}
