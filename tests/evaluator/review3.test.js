import { describe, it, expect } from 'vitest'
import { evaluateAll, getFormattedCopyAllText } from '../../src/services/evaluator.js'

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

  it('adds stored durations to dates and to each other', () => {
    expect(last('dur = 3 days\n2026-01-01 + dur')).toBe('Sun, Jan 4, 2026')
    expect(last('dur = 3 days\nstart = 2026-01-10\nstart - dur * 2')).toBe('Sun, Jan 4, 2026')
    expect(last('dur = 1 month\n2026-01-31 + dur')).toBe('Sat, Feb 28, 2026')
    expect(last('2026-01-01\n#1 + 3 days')).toBe('Sun, Jan 4, 2026')
    expect(last('start = 2026-01-01\n2 weeks + start - 1 day')).toBe('Wed, Jan 14, 2026')
    expect(last('dur = 2 days\ndur + 3 days')).toBe('5 days')
    expect(last('work = 8 hours\nwork + 30 mins')).toBe('8.5 hours')
    expect(errorOf('d = 2026-01-01\nd + 5 km')).toContain('Add or subtract dates')
    expect(errorOf('d = 2026-01-01\n3 days - d')).toContain('Add or subtract dates')
  })

  it('calculates factorials written with !', () => {
    expect(last('5!')).toBe('120')
    expect(last('n = 4\nn! + 1')).toBe('25')
    expect(last('(1 + 2)! * 2')).toBe('12')
    expect(last('2 * 3!^2')).toBe('72')
  })

  it('reports numbers with more than one decimal point', () => {
    expect(errorOf('1.2.3')).toContain('"1.2.3" is not a number')
    expect(errorOf('5 + 1.250.000')).toContain('"1.250.000" is not a number')
    expect(last('31.12.2026')).toBe('Thu, Dec 31, 2026')
  })

  it('knows the constants tau and phi', () => {
    expect(last('2 * phi')).toBe('3.2361')
    expect(last('tau')).toBe('6.2832')
  })

  it('shows the digits of very small results', () => {
    expect(last('1/30000')).toBe('0.00003333')
    expect(last('0.00005')).toBe('0.00005')
    expect(last('-1/30000')).toBe('-0.00003333')
    expect(last('0.3 - 0.2 - 0.1')).toBe('0')
    expect(last('0')).toBe('0')
  })

  it('allows time units as variable names', () => {
    expect(texts('month = 3\nmonth * 2\n5 months')).toEqual(['3', '6', '5 months'])
    expect(errorOf('month')).toContain('Unknown identifier')
  })

  it('takes percentages of values with units', () => {
    expect(last('20% of 5 km')).toBe('1 km')
    expect(last('20% off 5 km')).toBe('4 km')
    expect(last('increase 5 km by 10%')).toBe('5.5 km')
    expect(last('d = 10 kg\ndecrease d by 10%')).toBe('9 kg')
    expect(errorOf('increase 100 by 5 km')).toContain('must be a plain number')
  })

  it('accepts units in every function argument', () => {
    expect(last('max(5 km, 3 km)')).toBe('5 km')
    expect(last('compound(1000, 5%, 1 year, 1)')).toBe('1,050')
  })

  it('starts a section when its title begins with a digit', () => {
    const res = evaluateAll('=== 1st half ===\n5\n=== 2nd half ===\n6\nsubtotal')
    expect(res.sections.map((s) => s.title)).toEqual(['1st half', '2nd half'])
    expect(res.rendered[4].text).toBe('6')
    expect(evaluateAll('---5').rendered[0].text).toBe('-5')
  })

  it('prices a çeyrek as 1.75 g of 22 carat gold', () => {
    const inGrams = evaluateAll('1 çeyrek altın to gram altın').lineResults[0]
    expect(inGrams).toBeCloseTo((1.75 * 22) / 24, 6)
  })

  it('reads "in" after a number as inches', () => {
    expect(last('5 in to cm')).toBe('12.7 cm')
    expect(last('5 in in cm')).toBe('12.7 cm')
    expect(last('10 in + 2 in')).toBe('12 inches')
    expect(last('2.54 cm to in')).toBe('1 inch')
    expect(last('100 in usd')).toBe('100 USD')
    expect(last('12 km in miles')).toBe('7.4565 miles')
  })

  it('reads pounds as a weight in weight conversions and as money elsewhere', () => {
    expect(last('5 pounds to kg')).toBe('2.268 kg')
    expect(last('1 kg to pounds')).toBe('2.2046 lb')
    expect(last('5 pounds')).toBe('5 GBP')
    expect(last('78 pounds to usd')).toBe('100 USD')
    expect(last('100 usd to pounds')).toBe('78 GBP')
  })

  it('applies percentages stored in variables like literal ones', () => {
    expect(last('tax = 20%\n100 + tax')).toBe('120')
    expect(last('tax = 20%\n$100 - tax')).toBe('$80')
    expect(last('tax = 20%\n100 * tax')).toBe('20')
    expect(last('tax = 20%\ntax of 240')).toBe('48')
    expect(last('a = 5%\nb = 3%\n100 + a + b')).toBe('108.15')
    expect(last('a = 5%\nb = 3%\nc = a + b\n100 + c')).toBe('108')
    expect(last('tax = 20%\ntax = 20\n100 + tax')).toBe('120')
    expect(last('tax = 20%\ntax = 5\n100 + tax')).toBe('105')
    // Kept when evaluation resumes from a checkpoint in a long document
    const long = `tax = 20%\n${'1\n'.repeat(150)}`
    evaluateAll(`${long}100`)
    expect(last(`${long}100 + tax`)).toBe('120')
  })

  it('copies section headers as they are', () => {
    expect(getFormattedCopyAllText('=== Rent ===\n5 + 5')).toBe('=== Rent ===\n5 + 5 = 10')
  })
})
