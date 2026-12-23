// Hidden lines still calculate; the notepad keeps their row but doesn't show what is in it.
// A line is hidden by a trailing comment, so the state moves, saves, syncs and undoes with the text.
export const HIDE_MARKER = '// @hide'

export const hasHideMarker = (line) => line.trimEnd().endsWith(HIDE_MARKER)

export function hideLine(line) {
  return hasHideMarker(line) ? line : `${line} ${HIDE_MARKER}`
}

// Removes the marker and the one space hideLine puts before it
export function unhideLine(line) {
  if (!hasHideMarker(line)) return line
  const text = line.trimEnd().slice(0, -HIDE_MARKER.length)
  return text.endsWith(' ') ? text.slice(0, -1) : text
}

/**
 * Whether replacing text[start, end) with `insert` leaves every hidden line either untouched or
 * removed whole. Typing inside one would change text the user can't see.
 * @param {string} text  the full document
 * @param {Set<number>} hiddenLines  indexes of the hidden lines
 */
export function editKeepsHiddenLines(text, hiddenLines, start, end, insert) {
  if (hiddenLines.size === 0) return true
  let lineStart = 0
  return text.split('\n').every((line, idx) => {
    const from = lineStart
    const to = from + line.length
    lineStart = to + 1
    if (!hiddenLines.has(idx) || end < from || start > to) return true
    // Removed whole
    if (start <= from && end >= to && start < end) return true
    // Right before or after the line: it must stay a line of its own
    if (end === from) return insert ? insert.endsWith('\n') : start === 0 || text[start - 1] === '\n'
    if (start === to) return insert ? insert.startsWith('\n') : end === text.length || text[end] === '\n'
    return false
  })
}
