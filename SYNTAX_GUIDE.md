# çetele Syntax & Features Guide

**çetele** is a fast, offline-first notepad calculator built for live multi-currency, gold, crypto, and date math.

---

## 1. Basic Math & Line References

Write plain math expressions naturally across multiple lines.

```text
subtotal = 1,250.50
tax = 8.25% of subtotal
subtotal + tax

// Single-line comments
// This is a single line comment

// Python & C Multi-line Block Comments
"""
Python triple double-quote multi-line comment block
line 2 of comment
"""

'''
Python triple single-quote multi-line comment block
'''

/* C-style multi-line block comment */

// Line References
#1 + #2                // Line 1 + Line 2
L1 * 2                 // Line 1 multiplied by 2
line2 + 500            // Line 2 + 500
prev * 2               // Refers to the previous numeric result
total                  // Running total of all numeric lines above
```

---

## 2. Currency, Gold & Crypto Math

çetele automatically fetches live spot prices for fiat currencies, gold, and crypto assets.

```text
// Multi-currency arithmetic
10$ + 500 tl
100 usd to eur
0.5 btc + 2 eth to tl

// Gold & Precious Metals
1 gram altin to tl     // Live 2026 Gram Gold rate (~6,175 TL)
5 gram altin + 100$    // Adds $100 USD worth of gold to 5 grams
1 ceyrek to tl         // Quarter gold (1.75 g, 22 carat) in TL
10 oz gold to usd      // Spot gold (XAU) in USD

// Crypto Math (BTC, ETH, SOL, USDT, BNB, XRP, DOGE, ADA, AVAX)
a = 100 sol + 50$      // Evaluates to SOL and tracks the SOL unit
a + 10$                // Converts $10 USD to SOL before adding
a to usd               // Converts total SOL to USD
```

---

## 3. Date Arithmetic & Date Variables

Perform chained date calculations and store dates in variables:

```text
// Base date keywords
today                  // Sun, Aug 02, 2026
tomorrow               // Mon, Aug 03, 2026 (also yesterday)
now                    // Sun, Aug 02, 2026 09:20

// Date variables & chained math
start = today          // Assign date to variable 'start'
deadline = start + 2 weeks - 1 day + 2 months
event = now + 3 hours - 30 mins

// Date literals: ISO or dd.mm.yyyy
deadline = 2026-12-31  // same as 31.12.2026
deadline - today       // days between two dates, e.g. 98 days
now - today            // with a time: hours or minutes for short spans, e.g. 9.5 hours
days until 2026-12-31  // also weeks / months / years until
days since 2025-01-15  // time since a past date
```

---

## 4. Percentages & Unit Conversions

```text
// Percentages
15% of 240             // 36
20% off 89.99          // 71.992
increase 1,200 by 8%   // 1,296

// Units
12 km to miles
3 cups + 2 tbsp to ml
20 C to F              // 68 °F (also celsius, fahrenheit, kelvin)
100 km/h to mph        // 62.1371 mph (write compound units without spaces: m/s, m/s^2)

// Number Multiplier Suffixes (k, m, b, t)
500k                   // 500,000
2m                     // 2,000,000
1.5b                   // 1,500,000,000
3.2t                   // 3,200,000,000,000
$500k                  // $500,000
500k usd to tl         // Converts 500,000 USD to TL
```

---

## 4B. Tax, Loans, Section Averages & Historical Rates

```text
// Tax: a percent after + or -, optionally labelled
1000 + %20 kdv         // 1,200
1000 + 20% vat         // 1,200
vat = 20%              // a stored percentage works the same way
1000 + vat             // 1,200

// Loans and growth (rates as 3.5%; terms in months or "30 years")
loan(250k, 3.5%, 30 years)     // monthly payment: 1,122.6117
pmt(1%, 12, 1000)              // payment per period: 88.8488
compound(10k, 5%, 10 years)    // 16,470.095 (compounded monthly; 4th value sets times per year)

// Section summaries (lines since the header or last subtotal)
=== Expenses ===
rent = 1500
food = 450
average                // 975
count                  // 2

// Exchange rates on a past day
100 usd to tl @ 2025-01-01     // every currency, gold and crypto from 2024-03-02
100 usd to tl @ 2010-06-15     // back to 1999-01-04 for ~30 major currencies (ECB data)
// Weekends and holidays use the last business day before; the result is marked with *
```

---

## 5. Keyboard Shortcuts & Features

| Shortcut | Action |
| :--- | :--- |
| **`Ctrl + Z`** / **`Cmd + Z`** | **Undo** last typing or insertion step |
| **`Ctrl + Shift + Z`** / **`Ctrl + Y`** | **Redo** last undone step |
| **`Ctrl + Shift + C`** / **`Cmd + Shift + C`** | **Copy All** text with implicit calculated answers appended (`= result`) |
| **`Ctrl + K`** / **`Cmd + K`** | **Search** lines in every tab, switch tabs, or run any command |
| **`Alt + click`** a result (or its **`#N`** button) | Insert a **reference** to that line (`#5`) at the cursor |
| **`Tab`** / **`↑ ↓` then `Enter`** | Accept an **autocomplete** suggestion (variables, functions, currencies, units) |
| **`Alt + H`** (**`Option + H`** on Mac) | **Hide** or unhide the current line (or the selected lines) |
| **`Alt + N`** (**`Option + N`** on Mac) | Create **New Notepad Tab** |
| **`Alt + Shift + T`** | **Reopen** the last closed tab (also **`Ctrl + Z`** when the editor isn't focused) |
| **`Alt + D`** (**`Option + D`** on Mac) | Toggle **Decimals** ON / OFF |
| **`Ctrl + B`** / **`Cmd + B`** | Show or hide the **reference sidebar** |
| **`Ctrl + ,`** | Open **Settings & Local Data Management** |

---

### Hiding Lines
Hide a line with **`Alt + H`** (**`Option + H`** on Mac), the eye button beside its number, or **`Ctrl + K`** → "hide". With several lines selected, all of them are hidden. Hidden lines **still calculate**: variables, `#N` references and totals keep working. The row stays in place with dots instead of its text and result; click the **eye** next to its number (or press **`Alt + H`** on it) to unhide it. A hidden line can be deleted whole, but not edited until you unhide it.

A hidden line is stored with `// @hide` at its end, so it stays hidden after a reload, in cloud sync and in share links. Hiding is not private: anyone who opens your share link can unhide the lines. **Copy All** leaves them out. Section headers can't be hidden; fold the section instead.

### Version History
Every tab keeps earlier versions on your device: one when you pause typing for a few seconds, when you switch tabs or leave the page, and before the tab is cleared, restored, replaced by an import, or updated by cloud sync. Open **History** in the sidebar or search "history" with **`Ctrl + K`** to preview a version with its results and restore it. Restoring saves the current text as a version first, so it can be undone.

---

## 6. Shareable Links (URL Hash Sharing)

Click **Share Tab** in the sidebar to generate a live shareable link:
`https://cetele.online/#doc=<base64_payload>`

When anyone opens your shared link, **çetele** automatically decodes the payload offline and opens the document as a new tab!

---

## 7. Cloud Sync Architecture & Data Privacy ☁️

**çetele** combines offline-first local storage with optional Google OAuth Cloud Sync.

| Storage Mode | Active Tabs (`user_tabs`) | Saved Library (`saved_library`) |
| :--- | :--- | :--- |
| **Guest (Logged Out)** | Saved 100% locally in browser `IndexedDB` | Saved 100% locally in browser `IndexedDB` |
| **Google Cloud Sync** | ☁️ Synced to Supabase database | ☁️ Synced to Supabase database |

### Key Sync Rules:
1. **Instant Local Auto-Save**: Typing saves instantly to local `IndexedDB` with zero lag.
2. **2-Second Rate-Limited Throttle**: Cloud sync updates are throttled to a maximum of 1 request per 2 seconds while typing to prevent API spamming.
3. **PostgreSQL Row Level Security (RLS)**: Secured by PostgreSQL RLS (`auth.uid() = user_id`). Nobody can ever view, read, or modify another user's notes.
4. **Clean Sign Out**: Signing out reverts active tabs back to default guest templates and resets local templates so private notes aren't left behind.
