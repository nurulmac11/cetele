// @vitest-environment happy-dom
import { it, expect, vi, beforeEach, afterEach } from 'vitest'
import { startRateRefresh, ratesUpdatedAt } from '../src/services/evaluator/rates.js'

const MINUTE = 60 * 1000
const fetches = () => fetch.mock.calls.filter(([url]) => url.includes('er-api')).length
let online = true
let stop = null

beforeEach(() => {
  vi.useFakeTimers()
  online = true
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      if (!online) throw new Error('offline')
      return { ok: true, json: async () => ({ rates: { EUR: 0.9 }, usd: { eur: 0.9 } }) }
    })
  )
  ratesUpdatedAt.value = Date.now()
  stop = startRateRefresh()
})

afterEach(() => {
  stop()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('refreshes rates about once an hour while the page is open', async () => {
  await vi.advanceTimersByTimeAsync(50 * MINUTE)
  expect(fetches()).toBe(0)
  await vi.advanceTimersByTimeAsync(20 * MINUTE)
  expect(fetches()).toBe(1)
  await vi.advanceTimersByTimeAsync(40 * MINUTE)
  expect(fetches()).toBe(1)
})

it('loads rates when the connection comes back', async () => {
  ratesUpdatedAt.value = null
  window.dispatchEvent(new Event('online'))
  await vi.advanceTimersByTimeAsync(0)
  expect(fetches()).toBe(1)
  expect(ratesUpdatedAt.value).not.toBeNull()
})

it('waits until a background page is shown again', async () => {
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  await vi.advanceTimersByTimeAsync(120 * MINUTE)
  expect(fetches()).toBe(0)
  visibility.mockRestore()
  document.dispatchEvent(new Event('visibilitychange'))
  await vi.advanceTimersByTimeAsync(0)
  expect(fetches()).toBe(1)
})
