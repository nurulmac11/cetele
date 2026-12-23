// Local IndexedDB database service with localStorage fallback for Çetele

const DB_NAME = 'CeteleLocalDB'
const DB_VERSION = 3
const STORE_TABS = 'tabs'
const STORE_SAVED_TABS = 'saved_tabs'
const STORE_SETTINGS = 'settings'
const STORE_VERSIONS = 'tab_versions'

const LOCAL_STORAGE_TABS_KEY = 'cetele_local_tabs'
const LOCAL_STORAGE_SAVED_TABS_KEY = 'cetele_saved_tabs'
const LOCAL_STORAGE_SETTINGS_KEY = 'cetele_local_settings'
const LOCAL_STORAGE_VERSIONS_KEY = 'cetele_tab_versions'

// Versions kept per tab. The localStorage fallback keeps fewer, since its space is small.
export const MAX_VERSIONS_PER_TAB = 50
const MAX_FALLBACK_VERSIONS_PER_TAB = 15

let dbInstance = null

function openDatabase() {
  if (dbInstance && dbInstance.objectStoreNames.contains(STORE_VERSIONS)) {
    return Promise.resolve(dbInstance)
  }
  if (dbInstance) {
    try {
      dbInstance.close()
    } catch (e) {}
    dbInstance = null
  }

  if (typeof window === 'undefined' || !window.indexedDB) {
    return Promise.reject(new Error('IndexedDB not supported'))
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)

    request.onupgradeneeded = (event) => {
      const db = event.target.result
      if (!db.objectStoreNames.contains(STORE_TABS)) {
        const tabsStore = db.createObjectStore(STORE_TABS, { keyPath: 'id' })
        tabsStore.createIndex('position', 'position', { unique: false })
      }
      if (!db.objectStoreNames.contains(STORE_SAVED_TABS)) {
        const savedStore = db.createObjectStore(STORE_SAVED_TABS, { keyPath: 'id' })
        savedStore.createIndex('savedAt', 'savedAt', { unique: false })
      }
      if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
        db.createObjectStore(STORE_SETTINGS, { keyPath: 'key' })
      }
      if (!db.objectStoreNames.contains(STORE_VERSIONS)) {
        const versionsStore = db.createObjectStore(STORE_VERSIONS, { keyPath: 'id' })
        versionsStore.createIndex('tabId', 'tabId', { unique: false })
      }
    }

    request.onsuccess = (event) => {
      dbInstance = event.target.result
      resolve(dbInstance)
    }

    request.onerror = (event) => {
      console.warn('IndexedDB failed to open, falling back to localStorage:', event.target.error)
      reject(event.target.error)
    }
  })
}

// ----------------------------------------------------
// TABS CRUD (Active Notepad Tabs)
// ----------------------------------------------------

// Thrown when the browser refuses to store more data (quota exceeded)
export class StorageFullError extends Error {
  constructor(cause) {
    super('Browser storage is full')
    this.name = 'StorageFullError'
    this.cause = cause
  }
}

function isQuotaError(err) {
  return err?.name === 'QuotaExceededError' || err?.name === 'NS_ERROR_DOM_QUOTA_REACHED' || err?.code === 22
}

// id -> the record last written to IndexedDB, so a save writes only tabs that changed.
// null until the first load or save.
let writtenTabs = null

function tabRecord(tab, idx) {
  return {
    ...tab,
    position: idx,
    // Keep the tab's own edit time: cloud sync compares it against syncedAt
    updatedAt: tab.updatedAt || new Date().toISOString()
  }
}

function sameRecord(a, b) {
  if (!a || !b) return false
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  for (const key of keys) if (a[key] !== b[key]) return false
  return true
}

export async function getLocalTabs() {
  let fallbackTabs = []
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_TABS_KEY)
    if (raw) fallbackTabs = JSON.parse(raw)
  } catch (e) {}

  try {
    const db = await openDatabase()
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_TABS, 'readonly')
      const store = tx.objectStore(STORE_TABS)
      const request = store.getAll()

      request.onsuccess = () => {
        const tabs = request.result || []
        if (tabs.length > 0) {
          tabs.sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
          writtenTabs = new Map(tabs.map((t) => [t.id, { ...t }]))
          resolve(tabs)
        } else {
          // Tabs saved by older versions (or while IndexedDB was unavailable) move over on the next save
          resolve(fallbackTabs)
        }
      }
      request.onerror = () => resolve(fallbackTabs)
    })
  } catch (err) {
    return fallbackTabs
  }
}

/**
 * Saves all open tabs. With IndexedDB only changed tabs are written (and removed ones deleted);
 * localStorage is used only when IndexedDB is unavailable. Rejects with StorageFullError when
 * the browser is out of space, so the app can tell the user instead of losing edits silently.
 */
export async function saveLocalTabs(tabsArray) {
  const records = tabsArray.map(tabRecord)

  let db = null
  try {
    db = await openDatabase()
  } catch (err) {
    db = null
  }

  if (!db) {
    try {
      localStorage.setItem(LOCAL_STORAGE_TABS_KEY, JSON.stringify(records))
      return true
    } catch (err) {
      throw isQuotaError(err) ? new StorageFullError(err) : err
    }
  }

  const previous = writtenTabs
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_TABS, 'readwrite')
    const store = tx.objectStore(STORE_TABS)
    const keep = new Set(records.map((r) => r.id))

    const writeChanges = (storedIds) => {
      for (const record of records) {
        if (!sameRecord(previous?.get(record.id), record)) store.put(record)
      }
      for (const id of storedIds) {
        if (!keep.has(id)) store.delete(id)
      }
    }

    if (previous) {
      writeChanges(previous.keys())
    } else {
      const request = store.getAllKeys()
      request.onsuccess = () => writeChanges(request.result || [])
    }

    tx.oncomplete = () => resolve()
    const fail = () => reject(isQuotaError(tx.error) ? new StorageFullError(tx.error) : tx.error)
    tx.onerror = fail
    tx.onabort = fail
  })

  writtenTabs = new Map(records.map((r) => [r.id, r]))
  // IndexedDB holds the tabs now; a second copy in localStorage only used up its 5 MB
  try {
    localStorage.removeItem(LOCAL_STORAGE_TABS_KEY)
  } catch (e) {}
  return true
}

export async function deleteLocalTab(tabId) {
  try {
    const db = await openDatabase()
    await new Promise((resolve) => {
      const tx = db.transaction(STORE_TABS, 'readwrite')
      tx.objectStore(STORE_TABS).delete(tabId)
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    })
    writtenTabs?.delete(tabId)
  } catch (err) {
    try {
      const raw = localStorage.getItem(LOCAL_STORAGE_TABS_KEY)
      if (raw) {
        const current = JSON.parse(raw)
        localStorage.setItem(LOCAL_STORAGE_TABS_KEY, JSON.stringify(current.filter((t) => t.id !== tabId)))
      }
    } catch (e) {}
  }
  return true
}

// ----------------------------------------------------
// SAVED TABS LIBRARY CRUD
// ----------------------------------------------------

export async function getSavedLibraryTabs() {
  let fallbackData = []
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_SAVED_TABS_KEY)
    fallbackData = raw ? JSON.parse(raw) : []
  } catch (e) {}

  try {
    const db = await openDatabase()
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_SAVED_TABS, 'readonly')
      const store = tx.objectStore(STORE_SAVED_TABS)
      const request = store.getAll()

      request.onsuccess = () => {
        const saved = request.result || []
        saved.sort((a, b) => new Date(b.savedAt || 0) - new Date(a.savedAt || 0))
        resolve(saved.length > 0 ? saved : fallbackData)
      }
      request.onerror = () => resolve(fallbackData)
    })
  } catch (err) {
    return fallbackData
  }
}

export async function saveTabToLibrary(savedItem) {
  // Reuse existing ID if item already exists by ID or title+content
  let existingId = savedItem.id
  try {
    const currentRaw = localStorage.getItem(LOCAL_STORAGE_SAVED_TABS_KEY)
    const current = currentRaw ? JSON.parse(currentRaw) : []
    const existing = current.find(
      (i) =>
        (savedItem.id && String(i.id) === String(savedItem.id)) ||
        (i.title === savedItem.title && i.content === savedItem.content)
    )
    if (existing) {
      existingId = existing.id
    }
  } catch (e) {}

  const finalId = existingId || 'saved-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4)
  const itemToSave = {
    id: String(finalId),
    title: savedItem.title || 'Saved Tab',
    content: savedItem.content || '',
    savedAt: new Date().toISOString(),
    lineCount: (savedItem.content || '').split('\n').length
  }

  try {
    const currentRaw = localStorage.getItem(LOCAL_STORAGE_SAVED_TABS_KEY)
    const current = currentRaw ? JSON.parse(currentRaw) : []
    const idx = current.findIndex((i) => String(i.id) === String(itemToSave.id))
    if (idx >= 0) {
      current[idx] = itemToSave
    } else {
      current.unshift(itemToSave)
    }
    localStorage.setItem(LOCAL_STORAGE_SAVED_TABS_KEY, JSON.stringify(current))
  } catch (e) {
    console.error('LocalStorage saved tab error:', e)
  }

  try {
    const db = await openDatabase()
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_SAVED_TABS, 'readwrite')
      const store = tx.objectStore(STORE_SAVED_TABS)
      store.put(itemToSave)
      tx.oncomplete = () => resolve(itemToSave)
      tx.onerror = () => resolve(itemToSave)
    })
  } catch (err) {
    return itemToSave
  }
}

// Records that the account has these items, unless they were deleted here in the meantime
export async function markSavedTabsSynced(ids) {
  const synced = new Set(ids.map(String))
  try {
    const current = JSON.parse(localStorage.getItem(LOCAL_STORAGE_SAVED_TABS_KEY) || '[]')
    const marked = current.map((i) => (synced.has(String(i.id)) ? { ...i, synced: true } : i))
    localStorage.setItem(LOCAL_STORAGE_SAVED_TABS_KEY, JSON.stringify(marked))
  } catch (e) {}

  try {
    const db = await openDatabase()
    await new Promise((resolve) => {
      const tx = db.transaction(STORE_SAVED_TABS, 'readwrite')
      const store = tx.objectStore(STORE_SAVED_TABS)
      for (const id of synced) {
        const request = store.get(id)
        request.onsuccess = () => {
          if (request.result) store.put({ ...request.result, synced: true })
        }
      }
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    })
  } catch (err) {}
}

export async function saveAllSavedLibrary(libraryArray) {
  // Plain copies: IndexedDB can't store Vue's reactive objects
  const items = libraryArray.map((item) => ({ ...item }))
  try {
    localStorage.setItem(LOCAL_STORAGE_SAVED_TABS_KEY, JSON.stringify(items))
  } catch (e) {}

  try {
    const db = await openDatabase()
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_SAVED_TABS, 'readwrite')
      const store = tx.objectStore(STORE_SAVED_TABS)
      store.clear().onsuccess = () => {
        items.forEach((item) => store.put(item))
      }
      tx.oncomplete = () => resolve(true)
      tx.onerror = () => resolve(true)
    })
  } catch (err) {
    return true
  }
}

export async function deleteSavedTabFromLibrary(id) {
  try {
    const currentRaw = localStorage.getItem(LOCAL_STORAGE_SAVED_TABS_KEY)
    const current = currentRaw ? JSON.parse(currentRaw) : []
    const filtered = current.filter((i) => String(i.id) !== String(id))
    localStorage.setItem(LOCAL_STORAGE_SAVED_TABS_KEY, JSON.stringify(filtered))
  } catch (e) {}

  try {
    const db = await openDatabase()
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_SAVED_TABS, 'readwrite')
      const store = tx.objectStore(STORE_SAVED_TABS)
      store.delete(String(id))
      tx.oncomplete = () => resolve(true)
      tx.onerror = () => resolve(true)
    })
  } catch (err) {
    return true
  }
}

// ----------------------------------------------------
// SETTINGS / PROFILE CRUD
// ----------------------------------------------------

export async function getLocalSettings() {
  let fallbackData = null
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_SETTINGS_KEY)
    if (raw) fallbackData = JSON.parse(raw)
  } catch (e) {}

  try {
    const db = await openDatabase()
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_SETTINGS, 'readonly')
      const store = tx.objectStore(STORE_SETTINGS)
      const request = store.get('user_settings')

      request.onsuccess = () => {
        const idbVal = request.result?.value
        resolve(idbVal || fallbackData)
      }
      request.onerror = () => resolve(fallbackData)
    })
  } catch (err) {
    return fallbackData
  }
}

export async function saveLocalSettings(settingsObj) {
  try {
    localStorage.setItem(LOCAL_STORAGE_SETTINGS_KEY, JSON.stringify(settingsObj))
  } catch (e) {
    console.error('LocalStorage settings write failed:', e)
  }

  try {
    const db = await openDatabase()
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_SETTINGS, 'readwrite')
      const store = tx.objectStore(STORE_SETTINGS)
      store.put({ key: 'user_settings', value: settingsObj })
      tx.oncomplete = () => resolve(true)
      tx.onerror = () => resolve(true)
    })
  } catch (err) {
    return true
  }
}

export async function clearLocalDatabase() {
  writtenTabs = null
  localStorage.removeItem(LOCAL_STORAGE_TABS_KEY)
  localStorage.removeItem(LOCAL_STORAGE_SAVED_TABS_KEY)
  localStorage.removeItem(LOCAL_STORAGE_SETTINGS_KEY)
  localStorage.removeItem(LOCAL_STORAGE_VERSIONS_KEY)

  try {
    const db = await openDatabase()
    const tx = db.transaction([STORE_TABS, STORE_SAVED_TABS, STORE_SETTINGS, STORE_VERSIONS], 'readwrite')
    tx.objectStore(STORE_TABS).clear()
    tx.objectStore(STORE_SAVED_TABS).clear()
    tx.objectStore(STORE_SETTINGS).clear()
    tx.objectStore(STORE_VERSIONS).clear()
  } catch (e) {
    // ignore
  }
}

// ----------------------------------------------------
// TAB VERSION HISTORY
// ----------------------------------------------------

function readFallbackVersions() {
  try {
    const parsed = JSON.parse(localStorage.getItem(LOCAL_STORAGE_VERSIONS_KEY) || '{}')
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch (e) {
    return {}
  }
}

function writeFallbackVersions(byTab) {
  try {
    localStorage.setItem(LOCAL_STORAGE_VERSIONS_KEY, JSON.stringify(byTab))
  } catch (e) {
    console.warn('Could not store version history:', e)
  }
}

function newestFirst(a, b) {
  return (b.createdAt || '').localeCompare(a.createdAt || '')
}

/**
 * Stores a snapshot of a tab and drops the oldest beyond MAX_VERSIONS_PER_TAB.
 * @param {{ id: string, tabId: string, title: string, content: string, createdAt: string, reason: string }} version
 */
export async function addTabVersion(version) {
  try {
    const db = await openDatabase()
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_VERSIONS, 'readwrite')
      const store = tx.objectStore(STORE_VERSIONS)
      store.put(version)
      const request = store.index('tabId').getAll(version.tabId)
      request.onsuccess = () => {
        const extra = (request.result || []).sort(newestFirst).slice(MAX_VERSIONS_PER_TAB)
        extra.forEach((old) => store.delete(old.id))
      }
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  } catch (err) {
    const byTab = readFallbackVersions()
    byTab[version.tabId] = [version, ...(byTab[version.tabId] || [])]
      .sort(newestFirst)
      .slice(0, MAX_FALLBACK_VERSIONS_PER_TAB)
    writeFallbackVersions(byTab)
  }
}

// A tab's versions, newest first
export async function getTabVersions(tabId) {
  try {
    const db = await openDatabase()
    return await new Promise((resolve, reject) => {
      const request = db
        .transaction(STORE_VERSIONS, 'readonly')
        .objectStore(STORE_VERSIONS)
        .index('tabId')
        .getAll(tabId)
      request.onsuccess = () => resolve((request.result || []).sort(newestFirst))
      request.onerror = () => reject(request.error)
    })
  } catch (err) {
    return (readFallbackVersions()[tabId] || []).sort(newestFirst)
  }
}

// Removes all version history (sign-out, local data reset)
export async function clearTabVersions() {
  try {
    localStorage.removeItem(LOCAL_STORAGE_VERSIONS_KEY)
  } catch (e) {}
  try {
    const db = await openDatabase()
    await new Promise((resolve) => {
      const tx = db.transaction(STORE_VERSIONS, 'readwrite')
      tx.objectStore(STORE_VERSIONS).clear()
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    })
  } catch (e) {}
}
