import { computed } from 'vue'
import { hasHideMarker, hideLine, unhideLine, editKeepsHiddenLines } from '../../services/hiddenLines.js'

/**
 * Hiding what single lines say (see services/hiddenLines.js). Section headers can't be hidden: they fold.
 * @param {() => string} getContent  the full document
 * @param {() => object[]} getSections  evaluateAll(...).sections
 */
export function useHiddenLines(getContent, getSections) {
  const headerIndices = computed(() => new Set((getSections() || []).map((sec) => sec.headerIdx)))

  const hiddenLineIndices = computed(() => {
    const hidden = new Set()
    const content = getContent() || ''
    if (!content.includes('@hide')) return hidden
    content.split('\n').forEach((line, idx) => {
      if (hasHideMarker(line) && !headerIndices.value.has(idx)) hidden.add(idx)
    })
    return hidden
  })

  // The document with these lines hidden, or unhidden when all of them already are
  function toggleLines(indices) {
    const targets = new Set(indices.filter((idx) => !headerIndices.value.has(idx)))
    const change = [...targets].every((idx) => hiddenLineIndices.value.has(idx)) ? unhideLine : hideLine
    return (getContent() || '')
      .split('\n')
      .map((line, idx) => (targets.has(idx) ? change(line) : line))
      .join('\n')
  }

  const canReplace = (start, end, insert) =>
    editKeepsHiddenLines(getContent() || '', hiddenLineIndices.value, start, end, insert)

  // For the textarea's beforeinput event: stops edits to text that isn't visible
  function blockHiddenEdit(e) {
    const type = e.inputType || ''
    if (hiddenLineIndices.value.size === 0 || type.startsWith('history')) return
    let { selectionStart: start, selectionEnd: end } = e.target
    if (start === end && type.startsWith('delete')) {
      if (type.endsWith('Forward')) end++
      else start = Math.max(0, start - 1)
    }
    const isLineBreak = type === 'insertLineBreak' || type === 'insertParagraph'
    const insert = isLineBreak ? '\n' : (e.data ?? e.dataTransfer?.getData('text/plain') ?? '')
    if (!canReplace(start, end, insert)) e.preventDefault()
  }

  return { hiddenLineIndices, toggleLines, canReplace, blockHiddenEdit }
}
