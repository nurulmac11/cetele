import { getSupabase, isSupabaseConfigured } from './supabaseClient.js'
import { saveLocalTabs, markSavedTabsSynced } from './localDb.js'
import { newTabId } from './defaultTabs.js'

// Subscribe to auth state changes
export function subscribeToAuth(callback) {
  if (!isSupabaseConfigured) return () => {}

  let subscription = null
  let unsubscribed = false
  getSupabase()
    .then((client) => {
      if (unsubscribed || !client) return
      subscription = client.auth.onAuthStateChange((event, session) => {
        callback(session?.user || null, session, event)
      }).data.subscription
    })
    .catch((err) => console.error('Could not load Supabase:', err))

  return () => {
    unsubscribed = true
    subscription?.unsubscribe()
  }
}

// Get current session user
export async function getSessionUser() {
  if (!isSupabaseConfigured) return null
  try {
    const supabase = await getSupabase()
    const {
      data: { session }
    } = await supabase.auth.getSession()
    return session?.user || null
  } catch (e) {
    console.error('Error fetching Supabase session:', e)
    return null
  }
}

// Sign In with Google OAuth
export async function signInWithGoogle() {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase project URL and Key are not configured in environment variables.')
  }
  const supabase = await getSupabase()
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: typeof window !== 'undefined' ? window.location.origin : undefined
    }
  })
  if (error) throw error
  return data
}

let signingOut = false

// True while the user is signing out on purpose. Supabase sends the same SIGNED_OUT event when a
// session ends on its own (refresh token expired or revoked).
export const isSigningOut = () => signingOut

export function cancelPendingSync() {
  tabSync.cancel()
  librarySync.cancel()
}

// Sign Out
export async function signOut() {
  if (!isSupabaseConfigured) return
  // Push unsynced edits while the session is still valid; the app resets local tabs after sign-out
  await flushPendingSync()
  const supabase = await getSupabase()
  signingOut = true
  try {
    const { error } = await supabase.auth.signOut()
    if (error) throw error
  } finally {
    signingOut = false
  }
  cancelPendingSync()
}

// --- Write Queue & Throttling ---

const CLOUD_SYNC_MIN_INTERVAL = 2000 // Max 1 cloud sync request per 2 seconds

// Cloud writes run one at a time, so a delete can't race an upsert that is already in flight
let cloudQueue = Promise.resolve()

function enqueue(task) {
  const run = cloudQueue.then(task, task)
  cloudQueue = run.catch(() => {})
  return run
}

// Throttle that always sends the most recent arguments when the timer fires
function createThrottle(fn) {
  let timer = null
  let lastRun = 0
  let latestArgs = null

  function flush() {
    clearTimeout(timer)
    timer = null
    if (!latestArgs) return cloudQueue
    const args = latestArgs
    latestArgs = null
    lastRun = Date.now()
    return fn(...args)
  }

  function schedule(...args) {
    latestArgs = args
    if (timer) return
    const wait = Math.max(0, CLOUD_SYNC_MIN_INTERVAL - (Date.now() - lastRun))
    timer = setTimeout(flush, wait)
  }

  function cancel() {
    clearTimeout(timer)
    timer = null
    latestArgs = null
  }

  return { schedule, flush, cancel }
}

function resolveList(listOrGetter) {
  const list = typeof listOrGetter === 'function' ? listOrGetter() : listOrGetter
  return Array.isArray(list) ? list : []
}

// Postgres error for an ON CONFLICT target with no matching unique constraint
const NO_MATCHING_CONSTRAINT = '42P10'

// Upserts on (user_id, id). Databases that haven't run the per-user-ids migration only have a
// primary key on id, so fall back to that until the migration is applied.
async function upsertOwnRows(table, rows) {
  const supabase = await getSupabase()
  const result = await supabase.from(table).upsert(rows, { onConflict: 'user_id,id' })
  if (result.error?.code === NO_MATCHING_CONSTRAINT) {
    return supabase.from(table).upsert(rows, { onConflict: 'id' })
  }
  return result
}

function toMs(value) {
  if (!value) return 0
  const ms = typeof value === 'number' ? value : Date.parse(value)
  return Number.isFinite(ms) ? ms : 0
}

// --- Active Tabs Cloud Sync ---

// A tab has unsynced edits when it was never uploaded or was edited after its last upload
export function hasUnsyncedEdits(tab) {
  return !tab.syncedAt || toMs(tab.updatedAt) > toMs(tab.syncedAt)
}

function needsUpload(tab, idx) {
  return hasUnsyncedEdits(tab) || tab.syncedPosition !== idx
}

// Accepts the tabs array or a getter returning it; a getter is read when the write actually runs
export function syncTabsToCloud(tabs, userId) {
  if (!isSupabaseConfigured || !userId) return Promise.resolve()

  return enqueue(async () => {
    const list = resolveList(tabs)
    const pending = list.map((tab, idx) => ({ tab, idx })).filter(({ tab, idx }) => needsUpload(tab, idx))
    if (pending.length === 0) return

    const rows = pending.map(({ tab, idx }) => ({
      id: tab.id,
      user_id: userId,
      title: tab.title || `Tab ${idx + 1}`,
      content: tab.content || '',
      position: idx,
      updated_at: tab.updatedAt || new Date().toISOString()
    }))

    try {
      const { error } = await upsertOwnRows('user_tabs', rows)

      if (error) {
        console.warn('Supabase tabs sync warning:', error.message)
        return
      }
      // Mark with the timestamp that was sent: edits made during the request stay pending
      pending.forEach(({ tab }, i) => {
        tab.syncedAt = rows[i].updated_at
        tab.syncedPosition = rows[i].position
      })
      // Persist the sync markers so a reload still knows which tabs the cloud has
      await saveLocalTabs(list)
    } catch (err) {
      console.error('Failed to sync tabs to cloud:', err)
    }
  })
}

const tabSync = createThrottle(syncTabsToCloud)

export function throttledSyncTabsToCloud(tabs, userId) {
  tabSync.schedule(tabs, userId)
}

// --- Deletes ---
//
// A delete that fails (offline) is remembered and retried before the next fetch; otherwise the
// closed tab would come back from the cloud. Only ids are stored.

const PENDING_DELETES_KEY = 'cetele_pending_cloud_deletes'

function readPendingDeletes() {
  try {
    const parsed = JSON.parse(localStorage.getItem(PENDING_DELETES_KEY) || '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch (e) {
    return []
  }
}

function writePendingDeletes(list) {
  try {
    if (list.length > 0) localStorage.setItem(PENDING_DELETES_KEY, JSON.stringify(list))
    else localStorage.removeItem(PENDING_DELETES_KEY)
  } catch (e) {}
}

function forgetPendingDelete(table, id) {
  writePendingDeletes(readPendingDeletes().filter((d) => d.table !== table || d.id !== id))
}

// A closed tab was reopened, so it must not be deleted by a later retry
export function cancelCloudTabDelete(tabId) {
  forgetPendingDelete('user_tabs', tabId)
}

async function deleteCloudRow(table, id, userId) {
  try {
    const supabase = await getSupabase()
    const { error } = await supabase.from(table).delete().eq('id', id).eq('user_id', userId)
    if (error) console.warn(`Error deleting from ${table}, will retry:`, error.message)
    else forgetPendingDelete(table, id)
  } catch (err) {
    console.error(`Failed to delete from ${table}, will retry:`, err)
  }
}

function deleteFromCloud(table, id, userId) {
  if (!isSupabaseConfigured || !userId || !id) return Promise.resolve()
  forgetPendingDelete(table, id)
  writePendingDeletes([...readPendingDeletes(), { table, id, userId }])
  return enqueue(() => deleteCloudRow(table, id, userId))
}

// Retries the user's failed deletes. Call before fetching.
export function retryPendingDeletes(userId) {
  if (!isSupabaseConfigured || !userId) return Promise.resolve()
  return enqueue(async () => {
    for (const { table, id } of readPendingDeletes().filter((d) => d.userId === userId)) {
      await deleteCloudRow(table, id, userId)
    }
  })
}

// Leaves out rows whose delete hasn't reached the cloud yet
function withoutPendingDeletes(table, rows, userId) {
  const deleted = new Set(
    readPendingDeletes()
      .filter((d) => d.table === table && d.userId === userId)
      .map((d) => d.id)
  )
  return (rows || []).filter((row) => !deleted.has(row.id))
}

export function deleteCloudTab(tabId, userId) {
  return deleteFromCloud('user_tabs', tabId, userId)
}

// Returns the user's cloud tabs ([] when there are none), or null when the fetch failed
export async function fetchCloudTabs(userId) {
  if (!isSupabaseConfigured || !userId) return null

  try {
    const supabase = await getSupabase()
    const { data, error } = await supabase
      .from('user_tabs')
      .select('*')
      .eq('user_id', userId)
      .order('position', { ascending: true })

    if (error) {
      console.warn('Error fetching cloud tabs:', error.message)
      return null
    }

    return withoutPendingDeletes('user_tabs', data, userId).map((r) => {
      const updatedAt = new Date(r.updated_at).toISOString()
      return {
        id: r.id,
        title: r.title,
        content: r.content,
        position: r.position,
        isActive: false,
        updatedAt,
        syncedAt: updatedAt,
        syncedPosition: r.position
      }
    })
  } catch (err) {
    console.error('Failed to fetch cloud tabs:', err)
    return null
  }
}

// A never-synced local tab can share its id with an unrelated cloud tab (older versions gave every
// guest 'tab-1' and 'tab-2'). Gives such tabs a new id, so the merge keeps both documents.
// Returns the local tabs and a map of old id -> new id.
export function separateClashingTabs(localTabs, cloudTabs) {
  const cloudById = new Map((cloudTabs || []).map((t) => [t.id, t]))
  const renamed = new Map()
  const tabs = (localTabs || []).map((tab) => {
    const cloudTab = cloudById.get(tab.id)
    const isSameDocument = cloudTab && cloudTab.content === tab.content && cloudTab.title === tab.title
    if (!cloudTab || tab.syncedAt || isSameDocument) return tab
    const id = newTabId()
    renamed.set(tab.id, id)
    return { ...tab, id }
  })
  return { tabs, renamed }
}

// Combines local and cloud tabs instead of letting one side overwrite the other.
// - A tab in both places uses the cloud copy, unless the local copy has newer unsynced edits.
// - A local-only tab that was synced before was deleted on another device, so it is dropped
//   (unless it has unsynced edits).
// - A local-only tab that was never synced is kept, except throwaway tabs (isDisposable)
//   when the account already has tabs.
export function mergeCloudTabs(localTabs, cloudTabs, isDisposable = () => false) {
  const local = Array.isArray(localTabs) ? localTabs : []
  const cloud = Array.isArray(cloudTabs) ? cloudTabs : []
  if (cloud.length === 0) return [...local]

  const localById = new Map(local.map((t) => [t.id, t]))
  const merged = cloud.map((cloudTab) => {
    const localTab = localById.get(cloudTab.id)
    if (localTab && hasUnsyncedEdits(localTab) && toMs(localTab.updatedAt) > toMs(cloudTab.updatedAt)) {
      return localTab
    }
    return cloudTab
  })

  const cloudIds = new Set(cloud.map((t) => t.id))
  for (const localTab of local) {
    if (cloudIds.has(localTab.id)) continue
    if (!hasUnsyncedEdits(localTab)) continue
    if (!localTab.syncedAt && isDisposable(localTab)) continue
    merged.push(localTab)
  }
  return merged
}

// --- Saved Tabs Library Cloud Sync ---

// Combines the local and cloud libraries. Items saved here that the account never had are kept;
// items the account had before but no longer has were deleted on another device.
export function mergeCloudLibrary(localItems, cloudItems) {
  const cloudIds = new Set(cloudItems.map((item) => String(item.id)))
  const contentKey = (item) => JSON.stringify([item.title, item.content])
  const cloudContents = new Set(cloudItems.map(contentKey))
  const localOnly = localItems.filter(
    (item) => !item.synced && !cloudIds.has(String(item.id)) && !cloudContents.has(contentKey(item))
  )
  return [...cloudItems, ...localOnly].sort((a, b) => toMs(b.savedAt) - toMs(a.savedAt))
}

// Accepts the items or a getter returning them; uploads the ones the account doesn't have yet
export function syncLibraryToCloud(library, userId) {
  if (!isSupabaseConfigured || !userId) return Promise.resolve()

  return enqueue(async () => {
    const items = resolveList(library).filter((item) => !item.synced)
    if (items.length === 0) return

    const formattedRows = items.map((item) => ({
      id: String(item.id),
      user_id: userId,
      title: item.title || 'Untitled',
      content: item.content || '',
      saved_at: item.savedAt || new Date().toISOString()
    }))

    try {
      const { error } = await upsertOwnRows('saved_library', formattedRows)

      if (error) {
        console.warn('Supabase library sync warning:', error.message)
        return
      }
      items.forEach((item) => (item.synced = true))
      await markSavedTabsSynced(items.map((item) => item.id))
    } catch (err) {
      console.error('Failed to sync library to cloud:', err)
    }
  })
}

const librarySync = createThrottle(syncLibraryToCloud)

export function throttledSyncLibraryToCloud(library, userId) {
  librarySync.schedule(library, userId)
}

export function deleteCloudLibraryItem(itemId, userId) {
  return deleteFromCloud('saved_library', String(itemId), userId)
}

// Returns the account's saved items ([] when there are none), or null when the fetch failed
export async function fetchCloudLibrary(userId) {
  if (!isSupabaseConfigured || !userId) return null

  try {
    const supabase = await getSupabase()
    const { data, error } = await supabase
      .from('saved_library')
      .select('*')
      .eq('user_id', userId)
      .order('saved_at', { ascending: false })

    if (error) {
      console.warn('Error fetching cloud library:', error.message)
      return null
    }

    return withoutPendingDeletes('saved_library', data, userId).map((r) => ({
      id: r.id,
      title: r.title,
      content: r.content,
      savedAt: r.saved_at,
      synced: true
    }))
  } catch (err) {
    console.error('Failed to fetch cloud library:', err)
    return null
  }
}

// Sends any throttled writes now and waits for every queued write to finish
export async function flushPendingSync() {
  tabSync.flush()
  librarySync.flush()
  await cloudQueue
}
