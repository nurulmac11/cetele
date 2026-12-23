import { describe, it, expect } from 'vitest'
import { evaluateAll } from '../../src/services/evaluator.js'

const texts = (doc) => evaluateAll(doc).rendered.map((r) => r.text)
const last = (doc) => texts(doc).at(-1)
const errorOf = (doc) => evaluateAll(doc).rendered.at(-1).error

// Bugs found in the third project review
describe('Evaluator Engine - third review fixes', () => {
  it('adds fractions of hours, days and weeks to dates', () => {
    expect(last('2026-03-10 + 1.5 hours')).toBe('Tue, Mar 10, 2026 01:30')
    expect(last('2026-03-10 + 0.5 days')).toBe('Tue, Mar 10, 2026 12:00')
    expect(last('2026-03-10 - 1.5 weeks')).toBe('Fri, Feb 27, 2026 12:00')
    expect(last('2026-03-10 + 1.5 years')).toBe('Fri, Sep 10, 2027')
    expect(errorOf('2026-03-10 + 1.5 months')).toContain('whole months')
  })
})
