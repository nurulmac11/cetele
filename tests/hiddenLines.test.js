// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick, reactive } from 'vue'
import Notepad from '../src/components/Notepad.vue'
import { editKeepsHiddenLines, hideLine, unhideLine, hasHideMarker } from '../src/services/hiddenLines.js'
import { evaluateAll, getFormattedCopyAllText } from '../src/services/evaluator.js'
import { EXAMPLE_TEXT } from '../src/services/evaluator/constants.js'

describe('hidden line text', () => {
  it('marks and unmarks a line without changing it', () => {
    for (const line of ['a = 1', '', 'a = 1  ', '// note']) {
      expect(hasHideMarker(hideLine(line))).toBe(true)
      expect(unhideLine(hideLine(line))).toBe(line)
    }
    expect(hideLine(hideLine('a'))).toBe(hideLine('a'))
  })

  it('never changes what lines calculate to', () => {
    const values = (text) => evaluateAll(text).rendered.map((r) => (/num|date|err/.test(r.cls) ? r.text : ''))
    const lines = EXAMPLE_TEXT.split('\n')
    expect(values(lines.map(hideLine).join('\n'))).toEqual(values(EXAMPLE_TEXT))
  })

  it('is left out of Copy All, while later results still use it', () => {
    expect(getFormattedCopyAllText('a = 2 // @hide\na * 3')).toBe('a * 3 = 6')
  })
})

describe('editKeepsHiddenLines', () => {
  const text = 'a\nh // @hide\nb\n\nc'
  const from = 2
  const to = from + 'h // @hide'.length
  const allowed = (start, end, insert = '') => editKeepsHiddenLines(text, new Set([1]), start, end, insert)

  it('blocks changes inside a hidden line or joining text onto it', () => {
    expect(allowed(from + 1, from + 1, 'x')).toBe(false)
    expect(allowed(from + 1, from + 1, '\n')).toBe(false)
    expect(allowed(to, to, 'x')).toBe(false)
    expect(allowed(from, from, 'x')).toBe(false)
    expect(allowed(0, from + 2)).toBe(false)
    expect(allowed(from - 1, from)).toBe(false) // Backspace at its start
    expect(allowed(to, to + 1)).toBe(false) // Backspace at the start of the next line
  })

  it('allows new lines around it, deleting it whole, and edits elsewhere', () => {
    expect(allowed(from, from, '\n')).toBe(true)
    expect(allowed(to, to, '\n')).toBe(true)
    expect(allowed(from, to + 1)).toBe(true)
    expect(allowed(0, text.length, 'x')).toBe(true)
    expect(allowed(1, 1, 'x')).toBe(true)
    expect(allowed(to + 1, to + 1, 'x')).toBe(true)
  })
})

describe('hiding lines in the notepad', () => {
  function mountNotepad(content) {
    const tab = reactive({ id: 't1', title: 'T', content })
    const wrapper = mount(Notepad, {
      props: { tab, 'onUpdate:content': (value) => (tab.content = value) },
      attachTo: document.body
    })
    return { tab, wrapper, textarea: wrapper.find('textarea') }
  }
  const numbers = (wrapper) => wrapper.findAll('.num-text').map((n) => Number(n.text()))
  const altH = (textarea) => textarea.trigger('keydown', { key: '˙', code: 'KeyH', altKey: true })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('masks the text and result of a line hidden with Alt+H, keeps calculating it, and undoes', async () => {
    const { tab, wrapper, textarea } = mountNotepad('a = 5\nb = 7\na + b')
    textarea.element.setSelectionRange(8, 8)
    await altH(textarea)
    await nextTick()
    expect(tab.content).toBe('a = 5\nb = 7 // @hide\na + b')
    expect(textarea.element.selectionStart).toBe(8)
    expect(numbers(wrapper)).toEqual([1, 2, 3])
    expect(wrapper.findAll('.backdrop-line')[1].text()).toBe('••••••')
    const row = wrapper.findAll('.results .r')[1]
    expect(row.text()).not.toContain('7')
    expect(row.attributes('title')).not.toContain('7')
    expect(wrapper.findAll('.results .r')[2].text()).toContain('12')

    await textarea.trigger('keydown', { key: 'z', ctrlKey: true })
    expect(tab.content).toBe('a = 5\nb = 7\na + b')
    wrapper.unmount()
  })

  it('blocks typing in a hidden line but not in others', async () => {
    const { tab, wrapper, textarea } = mountNotepad('a = 5\nb = 7 // @hide\n')
    const type = (pos) => {
      textarea.element.setSelectionRange(pos, pos)
      const event = new InputEvent('beforeinput', { inputType: 'insertText', data: '1', cancelable: true })
      textarea.element.dispatchEvent(event)
      return !event.defaultPrevented
    }
    expect(type(8)).toBe(false)
    expect(type(5)).toBe(true)
    textarea.element.setSelectionRange(8, 8)
    await textarea.trigger('keydown', { key: 'Tab' })
    expect(tab.content).toBe('a = 5\nb = 7 // @hide\n')
    wrapper.vm.insertTextAtCursor('9')
    expect(tab.content).toBe('a = 5\nb = 7 // @hide\n9\n')
    wrapper.unmount()
  })

  it('hides every selected line except section headers', async () => {
    const { tab, wrapper, textarea } = mountNotepad('=== S ===\na = 1\nb = 2')
    textarea.element.setSelectionRange(0, textarea.element.value.length)
    await altH(textarea)
    expect(tab.content).toBe('=== S ===\na = 1 // @hide\nb = 2 // @hide')
    wrapper.unmount()
  })

  it('unhides a line with the eye next to its number', async () => {
    const { tab, wrapper } = mountNotepad('a = 5\nb = 7 // @hide\na + b')
    await wrapper.find('[aria-label="Unhide line 2"]').trigger('click')
    expect(tab.content).toBe('a = 5\nb = 7\na + b')
    expect(wrapper.findAll('.backdrop-line')[1].text()).toContain('b')
    wrapper.unmount()
  })
})
