export interface CalcEvaluation {
  display: string
  copyValue: string
  detail: string
}

/* Safe recursive-descent math parser (no eval / new Function) */
type Token = { type: 'num'; val: number } | { type: 'op'; val: string }

function tokenizeMath (expr: string): Token[] | null {
  const tokens: Token[] = []
  let i = 0
  while (i < expr.length) {
    const ch = expr[i]
    if (ch === ' ' || ch === '\t') {
      i++
      continue
    }
    if (/[0-9.]/.test(ch)) {
      let raw = ''
      let dots = 0
      while (i < expr.length && /[0-9.]/.test(expr[i])) {
        if (expr[i] === '.') dots++
        raw += expr[i++]
      }
      if (dots > 1 || raw === '.') return null
      const num = Number(raw)
      if (!Number.isFinite(num)) return null
      tokens.push({ type: 'num', val: num })
      continue
    }
    if ('+-*/%^()'.includes(ch)) {
      tokens.push({ type: 'op', val: ch })
      i++
      continue
    }
    return null
  }
  return tokens
}

function parseArithmetic (raw: string): number | null {
  const clean = raw.replace(/,/g, '').trim()
  if (!clean || !/[+\-*/%^]/.test(clean)) return null
  const tokens = tokenizeMath(clean)
  if (!tokens || tokens.length === 0) return null

  let pos = 0
  const peek = () => tokens[pos]
  const consume = () => tokens[pos++]

  function parseExpr (): number | null {
    let left = parseTerm()
    if (left === null) return null
    while (peek()?.type === 'op' && (peek()!.val === '+' || peek()!.val === '-')) {
      const op = consume().val as string
      const right = parseTerm()
      if (right === null) return null
      left = op === '+' ? left + right : left - right
    }
    return left
  }

  function parseTerm (): number | null {
    let left = parsePower()
    if (left === null) return null
    while (peek()?.type === 'op' && (peek()!.val === '*' || peek()!.val === '/' || peek()!.val === '%')) {
      const op = consume().val as string
      const right = parsePower()
      if (right === null) return null
      if ((op === '/' || op === '%') && right === 0) return null
      left = op === '*' ? left * right : op === '/' ? left / right : left % right
    }
    return left
  }

  function parsePower (): number | null {
    const base = parseUnary()
    if (base === null) return null
    if (peek()?.type === 'op' && peek()!.val === '^') {
      consume()
      const exp = parsePower()
      if (exp === null) return null
      return Math.pow(base, exp)
    }
    return base
  }

  function parseUnary (): number | null {
    if (peek()?.type === 'op' && (peek()!.val === '+' || peek()!.val === '-')) {
      const op = consume().val as string
      const inner = parseUnary()
      if (inner === null) return null
      return op === '-' ? -inner : inner
    }
    return parsePrimary()
  }

  function parsePrimary (): number | null {
    const tok = peek()
    if (!tok) return null
    if (tok.type === 'num') {
      consume()
      return tok.val
    }
    if (tok.type === 'op' && tok.val === '(') {
      consume()
      const inner = parseExpr()
      if (inner === null || peek()?.type !== 'op' || peek()!.val !== ')') return null
      consume()
      return inner
    }
    return null
  }

  const res = parseExpr()
  if (res === null || pos !== tokens.length || !Number.isFinite(res)) return null
  return res
}

function formatNumber (n: number): string {
  if (Number.isInteger(n)) return n.toLocaleString('en-US')
  const fixed = Number(n.toFixed(6))
  return fixed.toLocaleString('en-US', { maximumFractionDigits: 6 })
}

const DATA_BYTES: Record<string, number> = {
  b: 1,
  kb: 1024,
  mb: 1024 ** 2,
  gb: 1024 ** 3,
  tb: 1024 ** 4
}
const LENGTH_M: Record<string, number> = { mm: 0.001, cm: 0.01, m: 1, km: 1000, in: 0.0254, ft: 0.3048, mi: 1609.344 }
const WEIGHT_G: Record<string, number> = { g: 1, kg: 1000, oz: 28.3495, lb: 453.592 }
const CSS_PX: Record<string, number> = { px: 1, rem: 16, em: 16, pt: 96 / 72 }
const FX_USD: Record<string, number> = {
  usd: 1,
  idr: 15850,
  eur: 0.92,
  gbp: 0.79,
  sgd: 1.34,
  jpy: 151,
  myr: 4.45
}

function convertUnits (val: number, fromU: string, toU: string): CalcEvaluation | null {
  const f = fromU.toLowerCase()
  const t = toU.toLowerCase()
  const scaleConvert = (table: Record<string, number>, detail: string): CalcEvaluation | null => {
    if (!(f in table) || !(t in table)) return null
    const out = (val * table[f]) / table[t]
    const copyVal = String(Number(out.toFixed(6)))
    return {
      display: `= ${formatNumber(out)} ${t.toUpperCase()}`,
      copyValue: copyVal,
      detail
    }
  }

  if (f in DATA_BYTES && t in DATA_BYTES) return scaleConvert(DATA_BYTES, `${val} ${f.toUpperCase()} to ${t.toUpperCase()}`)
  if (f in LENGTH_M && t in LENGTH_M) return scaleConvert(LENGTH_M, `${val} ${f} to ${t}`)
  if (f in WEIGHT_G && t in WEIGHT_G) return scaleConvert(WEIGHT_G, `${val} ${f} to ${t}`)
  if (f in CSS_PX && t in CSS_PX) {
    const res = scaleConvert(CSS_PX, 'CSS (16px root base)')
    if (res) res.display = `= ${Number(((val * CSS_PX[f]) / CSS_PX[t]).toFixed(4))} ${t}`
    return res
  }
  if (f in FX_USD && t in FX_USD) {
    const out = (val / FX_USD[f]) * FX_USD[t]
    const copyVal = t === 'idr' || t === 'jpy' ? String(Math.round(out)) : String(Number(out.toFixed(2)))
    return {
      display: `≈ ${formatNumber(Number(copyVal))} ${t.toUpperCase()}`,
      copyValue: copyVal,
      detail: 'Approx cached FX rate'
    }
  }
  if ((f === 'c' || f === 'f' || f === 'k') && (t === 'c' || t === 'f' || t === 'k')) {
    const celsius = f === 'c' ? val : f === 'f' ? ((val - 32) * 5) / 9 : val - 273.15
    const out = t === 'c' ? celsius : t === 'f' ? (celsius * 9) / 5 + 32 : celsius + 273.15
    const copyVal = String(Number(out.toFixed(2)))
    return { display: `= ${formatNumber(Number(copyVal))} °${t.toUpperCase()}`, copyValue: copyVal, detail: 'Temperature' }
  }
  return null
}

export function evaluateCommandQuery (raw: string): CalcEvaluation | null {
  const q = raw.trim()
  if (!q || q.startsWith('>')) return null

  const unitMatch = q.match(/^(-?\d+(?:[.,]\d+)?)\s*([a-zA-Z]+)\s+(?:to|in)\s+([a-zA-Z]+)$/i)
  if (unitMatch) {
    const num = Number(unitMatch[1].replace(',', '.'))
    if (Number.isFinite(num)) {
      return convertUnits(num, unitMatch[2], unitMatch[3])
    }
  }

  const mathVal = parseArithmetic(q)
  if (mathVal !== null) {
    const rawStr = Number.isInteger(mathVal) ? String(mathVal) : String(Number(mathVal.toFixed(8)))
    return {
      display: `= ${formatNumber(mathVal)}`,
      copyValue: rawStr,
      detail: 'Calculator · Enter to copy'
    }
  }

  return null
}
