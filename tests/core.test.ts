import { describe, expect, it } from 'bun:test'
import * as fs from 'fs'
import * as path from 'path'
import { evaluateCommandQuery } from '../src/renderer/features/calculator'
import { activateOnKey } from '../src/renderer/solid/a11y'
import { registrableDomain } from '../src/shared/domain'

describe('Command Bar Calculator & Unit Converter', () => {
  it('evaluates arithmetic expressions safely', () => {
    expect(evaluateCommandQuery('2 + 3 * 4')?.copyValue).toBe('14')
    expect(evaluateCommandQuery('(10 + 5) / 3')?.copyValue).toBe('5')
  })

  it('converts temperature and length units', () => {
    expect(evaluateCommandQuery('100 c to f')?.copyValue).toBe('212')
    expect(evaluateCommandQuery('1 km to m')?.copyValue).toBe('1000')
  })

  it('returns null for non-math queries', () => {
    expect(evaluateCommandQuery('github.com')).toBeNull()
    expect(evaluateCommandQuery('hello world')).toBeNull()
  })
})

describe('Password Vault Domain Matching', () => {
  it('matches registrable domains across subdomains like Apple/Google/Indonesian gov', () => {
    expect(registrableDomain('account.apple.com')).toBe('apple.com')
    expect(registrableDomain('appstoreconnect.apple.com')).toBe('apple.com')
    expect(registrableDomain('idmsa.apple.com')).toBe('apple.com')
    expect(registrableDomain('auth.inapas.go.id')).toBe('inapas.go.id')
    expect(registrableDomain('evil-apple.com')).toBe('evil-apple.com')
  })
})

describe('Accessibility Helpers & HTML Invariants', () => {
  it('activateOnKey triggers callback on Enter and Space only', () => {
    let count = 0
    const handler = activateOnKey(() => {
      count++
    })
    let prevented = false
    handler({ key: 'Enter', preventDefault: () => (prevented = true) } as unknown as KeyboardEvent)
    expect(count).toBe(1)
    expect(prevented).toBe(true)

    handler({ key: ' ', preventDefault: () => {} } as unknown as KeyboardEvent)
    expect(count).toBe(2)

    handler({ key: 'Tab', preventDefault: () => {} } as unknown as KeyboardEvent)
    expect(count).toBe(2)
  })

  it('index.html has accessible dialogs, live regions, and labeled icon buttons', () => {
    const html = fs.readFileSync(path.resolve(import.meta.dir, '../src/renderer/index.html'), 'utf8')
    expect(html).toContain('id="cmd-overlay" class="overlay hidden" role="dialog" aria-modal="true"')
    expect(html).toContain('id="settings-overlay" class="overlay hidden" role="dialog" aria-modal="true"')
    expect(html).toContain('id="preset-overlay" class="overlay hidden" role="dialog" aria-modal="true"')
    expect(html).toContain('id="toast" class="toast hidden" role="status" aria-live="polite"')
    expect(html).toContain('id="crash-overlay" class="crash-overlay hidden" role="alert" aria-live="assertive"')

    const btns = [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)]
    const unlabeledIconBtns = btns.filter((m) => {
      const attrs = m[1]
      const inner = m[2].replace(/<[^>]+>/g, '').trim()
      return !inner && !/aria-label=/.test(attrs) && !/title=/.test(attrs)
    })
    expect(unlabeledIconBtns.length).toBe(0)
  })
})
