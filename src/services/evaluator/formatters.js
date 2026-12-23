export function stripCommaSeparators(str) {
  if (!str) return ''
  return str.replace(/\b(\d{1,3})(?:,(\d{3}))+(?!\d)/g, (match) => match.replace(/,/g, ''))
}

function pad2(n) {
  return n < 10 ? '0' + n : '' + n
}

export function fmtDate(d) {
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  return `${days[d.getDay()]}, ${months[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`
}

export function fmtDateTime(d) {
  return `${fmtDate(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

// Display names for units mathjs spells out (degC -> °C, mi / h -> mph)
const UNIT_DISPLAY = { degC: '°C', degF: '°F', 'mi / h': 'mph', 'km / h': 'km/h', 'm / s': 'm/s' }

// Singular -> plural for whole-word units, so "1.5 hour" reads "1.5 hours" and "1 days" reads "1 day"
const UNIT_PLURALS = {
  second: 'seconds',
  minute: 'minutes',
  hour: 'hours',
  day: 'days',
  week: 'weeks',
  month: 'months',
  year: 'years',
  mile: 'miles',
  inch: 'inches',
  foot: 'feet',
  yard: 'yards',
  cup: 'cups',
  tablespoon: 'tablespoons',
  teaspoon: 'teaspoons',
  liter: 'liters',
  litre: 'litres',
  gallon: 'gallons',
  ounce: 'ounces',
  pound: 'pounds',
  acre: 'acres'
}
const UNIT_SINGULARS = Object.fromEntries(Object.entries(UNIT_PLURALS).map(([one, many]) => [many, one]))

// "kg kg" -> "kg^2", "m m / s" -> "m^2/s": mathjs lists repeated units separately
function collapseRepeatedUnits(unitStr) {
  return unitStr
    .split(' / ')
    .map((part) => {
      const powers = new Map()
      for (const token of part.split(' ').filter(Boolean)) {
        const [base, exp = '1'] = token.split('^')
        powers.set(base, (powers.get(base) || 0) + Number(exp))
      }
      return [...powers].map(([base, exp]) => (exp === 1 ? base : `${base}^${exp}`)).join(' ')
    })
    .join('/')
}

function prettyUnit(unitStr, value) {
  if (UNIT_DISPLAY[unitStr]) return UNIT_DISPLAY[unitStr]
  const unit = collapseRepeatedUnits(unitStr)
  if (typeof value === 'number') {
    const isOne = Math.abs(Number(value.toPrecision(12))) === 1 // conversions can give 0.9999999999999999
    if (isOne && UNIT_SINGULARS[unit]) return UNIT_SINGULARS[unit]
    if (!isOne && UNIT_PLURALS[unit]) return UNIT_PLURALS[unit]
  }
  return unit
}

// Creating an Intl.NumberFormat is expensive (toLocaleString makes one per call and took most of
// the evaluation time), so keep one per decimal setting
const numberFormats = new Map()

function numberFormat(minDecimals, maxDecimals) {
  const key = `${minDecimals}:${maxDecimals}`
  let format = numberFormats.get(key)
  if (!format) {
    format = new Intl.NumberFormat('en-US', { minimumFractionDigits: minDecimals, maximumFractionDigits: maxDecimals })
    numberFormats.set(key, format)
  }
  return format
}

// Below this a value has no digits left in 4 decimals, so it is shown with 4 significant digits
const SMALL_VALUE = 0.001
// ...unless it is so small that it is only float noise (0.3 - 0.2 - 0.1)
const FLOAT_NOISE = 1e-12
const smallNumberFormat = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 4 })

export function formatValue(v, options = {}) {
  const { disableFloat = false } = options
  if (v === null || v === undefined) return ''
  if (v instanceof Date) {
    return v.getHours() === 0 && v.getMinutes() === 0 ? fmtDate(v) : fmtDateTime(v)
  }
  if (typeof v === 'number') {
    if (isNaN(v)) return '—'
    if (!isFinite(v)) return v > 0 ? 'Infinity' : '-Infinity'
    if (disableFloat && Number.isInteger(v)) {
      return numberFormat(0, 3).format(v)
    }
    // Drop float noise (0.1 + 0.2 = 0.30000000000000004) before choosing decimals
    const abs = Math.abs(Number(v.toPrecision(12)))
    if (abs < FLOAT_NOISE) return '0'
    if (abs < SMALL_VALUE && !disableFloat) return smallNumberFormat.format(v)
    const dec = abs % 1 === 0 ? 0 : (abs * 10) % 1 === 0 ? 1 : abs >= 1000 ? 0 : 2
    return numberFormat(disableFloat ? 0 : dec, disableFloat ? 0 : 4).format(v)
  }
  if (typeof v === 'object' && v.isUnit) {
    const unitStr = v.formatUnits ? v.formatUnits() : String(v.fixPrefix ? v.fixPrefix() : v)
    let val = v.value
    if (typeof v.toNumber === 'function') {
      try {
        val = v.toNumber(unitStr)
      } catch (e) {}
    }
    return `${formatValue(val, options)} ${prettyUnit(unitStr, val)}`
  }
  if (typeof v === 'object' && v.value !== undefined) {
    return formatValue(v.value, options)
  }
  return String(v)
}

export function formatValueWithSymbol(val, symbol, options = {}) {
  if (val === null || val === undefined || isNaN(val)) return '—'
  const isGoldOrCrypto = [
    'GRAM_GOLD',
    'CEYREK_GOLD',
    'XAU',
    'BTC',
    'ETH',
    'SOL',
    'USDT',
    'BNB',
    'XRP',
    'DOGE',
    'ADA',
    'AVAX'
  ].includes(symbol)
  const effectiveOptions = isGoldOrCrypto ? { ...options, disableFloat: false } : options

  let formattedNum
  if (typeof val === 'number') {
    const abs = Math.abs(val)
    if (isGoldOrCrypto) {
      const maxDecimals = ['BTC', 'ETH', 'SOL', 'XAU'].includes(symbol) ? 6 : 2
      formattedNum = numberFormat(abs % 1 === 0 ? 0 : 2, maxDecimals).format(val)
    } else {
      formattedNum = formatValue(val, effectiveOptions)
    }
  } else {
    formattedNum = String(val)
  }

  // Prefix symbols go after the minus sign: -$5, not $-5
  const prefixSymbols = ['$', '€', '£', '₺', '¥', '₹']
  if (prefixSymbols.includes(symbol) && formattedNum.startsWith('-')) {
    return `-${symbol}${formattedNum.slice(1)}`
  }

  switch (symbol) {
    case '$':
      return `$${formattedNum}`
    case '€':
      return `€${formattedNum}`
    case '£':
      return `£${formattedNum}`
    case '₺':
      return `₺${formattedNum}`
    case '¥':
      return `¥${formattedNum}`
    case '₹':
      return `₹${formattedNum}`
    case 'TL':
    case 'TRY':
      return `${formattedNum} TL`
    case 'GRAM_GOLD':
      return `${formattedNum} gram gold`
    case 'CEYREK_GOLD':
      return `${formattedNum} çeyrek gold`
    case 'XAU':
      return `${formattedNum} oz gold`
    default:
      return `${formattedNum} ${symbol}`
  }
}
