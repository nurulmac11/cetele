import { EXAMPLE_TEXT, MONTHLY_BUDGET_TEXT, LEGACY_DEFAULT_TAB_CONTENTS } from './evaluator/constants.js'

// The example tabs a new visitor starts with
const DEFAULT_TABS = [
  { title: 'Calculator', content: EXAMPLE_TEXT, position: 0, isActive: true },
  { title: 'Monthly Budget', content: MONTHLY_BUDGET_TEXT, position: 1, isActive: false }
]

export function newTabId(prefix = 'tab') {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

// Fresh copies, so edits never touch the templates. Each copy gets its own ids: with fixed ids,
// a guest's edited example would overwrite the account's tab of the same id at sign-in.
export function defaultTabs() {
  return DEFAULT_TABS.map((tab) => ({ id: newTabId(), ...tab }))
}

// A guest example tab nobody has edited; not worth adding to an account that already has tabs
export function isUntouchedDefaultTab(tab) {
  return DEFAULT_TABS.some(
    (def) =>
      def.title === tab.title && (def.content === tab.content || LEGACY_DEFAULT_TAB_CONTENTS.includes(tab.content))
  )
}
