const MAX_STEPS = 100
const GROUP_KEYSTROKES_MS = 300

/**
 * Undo/redo for the notepad. Keystrokes within 300 ms form one step. Each tab keeps its own
 * history while other tabs or pages are shown.
 * @param {(content: string) => void} applyContent  replaces the document text (undo/redo)
 * @param {Map<string, { stack: string[], index: number }>} histories  tab id -> its history. Owned by the
 *           app, because the notepad is recreated for every tab.
 */
export function useUndoHistory(applyContent, histories) {
  let current = { stack: [], index: -1 }
  let applying = false
  let groupTimer = null
  let waiting = null // typed text whose step hasn't been recorded yet

  function record(content) {
    // A pending keystroke step would otherwise add older text on top of this one
    clearTimeout(groupTimer)
    waiting = null
    if (applying) return
    const { stack } = current
    if (stack[current.index] === content) return
    stack.splice(current.index + 1)
    stack.push(content)
    if (stack.length > MAX_STEPS) stack.shift()
    current.index = stack.length - 1
  }

  // Records after typing pauses, so a burst of keystrokes is one undo step
  function recordSoon(content) {
    clearTimeout(groupTimer)
    waiting = content
    groupTimer = setTimeout(flush, GROUP_KEYSTROKES_MS)
  }

  function flush() {
    if (waiting !== null) record(waiting)
  }

  function step(delta) {
    // Undoing right after typing: that text is a step of its own, to undo now and redo later
    flush()
    const target = current.index + delta
    if (target < 0 || target >= current.stack.length) return
    current.index = target
    applying = true
    applyContent(current.stack[target])
    setTimeout(() => {
      applying = false
    }, 50)
  }

  const undo = () => step(-1)
  const redo = () => step(1)

  // Continues (or starts) a tab's history
  function openTab(id, content) {
    flush()
    applying = false
    current = histories.get(id) || { stack: [], index: -1 }
    histories.set(id, current)
    // Content may have changed elsewhere (cloud sync, import) while the tab was hidden
    record(content)
  }

  return { record, recordSoon, flush, undo, redo, openTab }
}
