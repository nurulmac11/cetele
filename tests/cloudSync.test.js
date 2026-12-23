// @vitest-environment happy-dom
// The whole app against an in-memory Supabase: signing in and out, offline use and local resets
import 'fake-indexeddb/auto'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const cloud = vi.hoisted(() => ({ tables: {}, user: null, onAuth: null, offline: false }))

function fakeTable(name) {
  const query = (kind) => {
    const filters = []
    const chain = {
      eq(column, value) {
        filters.push([column, value])
        return chain
      },
      order: () => chain,
      then(resolve) {
        if (cloud.offline) return resolve({ data: null, error: { message: 'offline' } })
        const matches = (row) => filters.every(([column, value]) => row[column] === value)
        const rows = cloud.tables[name].filter(matches).map((row) => ({ ...row }))
        if (kind === 'delete') cloud.tables[name] = cloud.tables[name].filter((row) => !matches(row))
        return resolve({ data: rows, error: null })
      }
    }
    return chain
  }
  return {
    select: () => query('select'),
    delete: () => query('delete'),
    async upsert(rows) {
      if (cloud.offline) return { error: { message: 'offline' } }
      for (const row of rows) {
        const stored = cloud.tables[name].find((r) => r.id === row.id && r.user_id === row.user_id)
        if (!stored) cloud.tables[name].push({ ...row })
        else if (!(row.updated_at < stored.updated_at)) Object.assign(stored, row)
      }
      return { error: null }
    }
  }
}

vi.mock('../src/services/supabaseClient.js', () => ({
  isSupabaseConfigured: true,
  checkIsSupabaseConfigured: () => true,
  getSupabase: async () => ({
    from: fakeTable,
    auth: {
      getSession: async () => ({ data: { session: cloud.user ? { user: cloud.user } : null } }),
      onAuthStateChange(callback) {
        cloud.onAuth = callback
        return { data: { subscription: { unsubscribe() {} } } }
      },
      async signOut() {
        cloud.user = null
        cloud.onAuth('SIGNED_OUT', null)
        return { error: null }
      }
    }
  })
}))

const { default: App } = await import('../src/App.vue')
const { clearLocalDatabase, getLocalTabs, saveLocalTabs, getSavedLibraryTabs, saveTabToLibrary, saveAllSavedLibrary } =
  await import('../src/services/localDb.js')
const { _resetVersionMemory } = await import('../src/services/versionService.js')

const USER = { id: 'user-1', email: 'someone@example.com' }
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const cloudTab = (id, content) => ({
  id,
  user_id: USER.id,
  title: id,
  content,
  position: 0,
  updated_at: '2026-09-01T00:00:00.000Z'
})
const cloudContents = () => cloud.tables.user_tabs.map((t) => t.content)
const tabTitles = () => wrapper.findAll('.tabs-list [role="tab"] .tab-title').map((t) => t.text())
const editorText = () => wrapper.find('textarea').element.value

let wrapper = null

async function openApp() {
  wrapper = mount(App, { attachTo: document.body })
  await wait(100)
  await flushPromises()
}

async function signIn() {
  cloud.user = USER
  cloud.onAuth('SIGNED_IN', { user: USER })
  await wait(100)
}

// Types into the editor and waits for the debounced save
async function type(text) {
  await wrapper.find('textarea').setValue(text)
  await wait(420)
}

beforeEach(async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: false, status: 503, json: async () => ({}) }))
  )
  await clearLocalDatabase()
  _resetVersionMemory()
  localStorage.clear()
  localStorage.setItem('cetele_welcome_seen', 'true')
  Object.assign(cloud, { tables: { user_tabs: [], saved_library: [] }, user: null, offline: false })
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('Leaving the page', () => {
  it('saves text typed just before the page is hidden', async () => {
    await saveLocalTabs([{ id: 'a', title: 'a', content: 'before', isActive: true }])
    await openApp()
    await wrapper.find('textarea').setValue('typed just before closing')
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    visibility.mockRestore()
    await wait(50) // well under the 350 ms save delay
    expect((await getLocalTabs())[0].content).toBe('typed just before closing')
  })
})

describe('Signing in', () => {
  it('keeps both documents when a guest tab has the id of a cloud tab', async () => {
    await saveLocalTabs([{ id: 'tab-1', title: 'Mine', content: 'guest work', isActive: true }])
    cloud.tables.user_tabs = [cloudTab('tab-1', 'cloud work')]
    await openApp()
    await type('guest work, edited')
    await signIn()

    expect(cloudContents().sort()).toEqual(['cloud work', 'guest work, edited'])
    expect(editorText()).toBe('guest work, edited')
  })

  it('drops untouched example tabs when the account has tabs', async () => {
    cloud.tables.user_tabs = [cloudTab('a', 'cloud work')]
    await openApp()
    await signIn()
    expect(tabTitles()).toEqual(['a'])
    expect(cloudContents()).toEqual(['cloud work'])
  })

  it('gives example tabs different ids on every start', async () => {
    const { defaultTabs } = await import('../src/services/defaultTabs.js')
    const ids = [...defaultTabs(), ...defaultTabs()].map((t) => t.id)
    expect(new Set(ids).size).toBe(4)
  })
})

describe('Resetting local data', () => {
  it('leaves the account untouched and loads it again', async () => {
    cloud.tables.user_tabs = [cloudTab('tab-1', 'cloud work')]
    cloud.user = USER
    await openApp()
    wrapper.findComponent({ name: 'SettingsModal' }).vm.$emit('reset-local-data')
    await flushPromises()
    await wrapper.find('.btn-confirm-danger').trigger('click')
    await wait(500)

    expect(cloudContents()).toEqual(['cloud work'])
    expect(editorText()).toBe('cloud work')
  })
})

describe('Saved library', () => {
  const cloudItem = (id) => ({ id, user_id: USER.id, title: id, content: id, saved_at: '2026-09-01T00:00:00.000Z' })
  const localTitles = async () => (await getSavedLibraryTabs()).map((i) => i.title).sort()

  it('merges items saved as a guest with the account library', async () => {
    cloud.tables.saved_library = [cloudItem('from cloud')]
    await saveTabToLibrary({ title: 'saved as guest', content: 'x' })
    await openApp()
    await signIn()
    expect(await localTitles()).toEqual(['from cloud', 'saved as guest'])
    expect(cloud.tables.saved_library.map((i) => i.title).sort()).toEqual(['from cloud', 'saved as guest'])
    expect((await getSavedLibraryTabs()).every((i) => i.synced)).toBe(true)
  })

  it('drops items deleted on another device, even the last one', async () => {
    await saveAllSavedLibrary([{ id: 'gone', title: 'gone', content: 'x', synced: true }])
    cloud.user = USER
    await openApp()
    expect(await localTitles()).toEqual([])
    expect(cloud.tables.saved_library).toEqual([])
  })
})

describe('Signing out', () => {
  beforeEach(async () => {
    cloud.tables.user_tabs = [cloudTab('a', 'cloud work')]
    cloud.user = USER
    await openApp()
  })

  it('keeps unsynced edits when the session ends on its own', async () => {
    cloud.offline = true
    await type('not uploaded yet')
    cloud.onAuth('SIGNED_OUT', null)
    await wait(50)
    expect(editorText()).toBe('not uploaded yet')
    expect((await getLocalTabs()).map((t) => t.content)).toEqual(['not uploaded yet'])
  })

  it('goes back to the examples when the session ends and the cloud has everything', async () => {
    cloud.onAuth('SIGNED_OUT', null)
    await wait(50)
    expect(tabTitles()).toEqual(['Calculator', 'Monthly Budget'])
  })

  it('goes back to the examples when the user signs out, even with unsynced edits', async () => {
    const { signOut } = await import('../src/services/syncService.js')
    cloud.offline = true
    await type('discarded on purpose')
    await signOut()
    await wait(50)
    expect(tabTitles()).toEqual(['Calculator', 'Monthly Budget'])
  })
})

describe('Deleting while offline', () => {
  const reopenApp = async () => {
    wrapper.unmount()
    await openApp()
  }

  beforeEach(async () => {
    cloud.tables.user_tabs = [cloudTab('a', 'A'), cloudTab('b', 'B')]
    cloud.user = USER
    await openApp()
    cloud.offline = true
    await wrapper.findAll('.btn-tab-close').at(-1).trigger('click')
    await wait(420)
  })

  it('deletes the closed tab from the cloud once back online', async () => {
    cloud.offline = false
    await reopenApp()
    expect(tabTitles()).toEqual(['a'])
    expect(cloudContents()).toEqual(['A'])
    expect(localStorage.getItem('cetele_pending_cloud_deletes')).toBeNull()
  })

  it('keeps a tab that was reopened before the delete went through', async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'T', code: 'KeyT', altKey: true, shiftKey: true }))
    await wait(420)
    cloud.offline = false
    await reopenApp()
    expect(tabTitles()).toEqual(['a', 'b'])
    expect(cloudContents().sort()).toEqual(['A', 'B'])
  })
})
