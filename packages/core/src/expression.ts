// SPDX-License-Identifier: AGPL-3.0-or-later
export interface Expression {
  evaluate(x: number): number
  invert?: (value: number) => number
  affine?: { scale: number; add: number }
  /** Formula output is available on expressions returned by the parser. */
  native?: string
  asap2?: string
  /** A symbolic inverse in native expression syntax, when portable and uniquely determined. */
  inverseFormula?: (argument: string) => string
}

function affine(scale: number, add: number): Expression {
  return {
    evaluate: (x) => x * scale + add,
    affine: { scale, add },
    invert: scale ? (y) => (y - add) / scale : undefined,
    inverseFormula: scale
      ? (v) => (scale === 1 && !add ? v : '((' + v + ')-(' + add + '))/(' + scale + ')')
      : undefined,
  }
}
const functions = new Map<
  string,
  [(...args: number[]) => number, number, ((n: number) => number)?]
>([
  ['abs', [Math.abs, 1]],
  ['sqrt', [Math.sqrt, 1, (y) => (y >= 0 ? y * y : NaN)]],
  ['exp', [Math.exp, 1, Math.log]],
  ['ln', [Math.log, 1, Math.exp]],
  ['log', [Math.log10, 1, (y) => 10 ** y]],
  ['log10', [Math.log10, 1, (y) => 10 ** y]],
  ['asin', [Math.asin, 1]],
  ['acos', [Math.acos, 1]],
  ['atan', [Math.atan, 1]],
  ['sinh', [Math.sinh, 1]],
  ['cosh', [Math.cosh, 1]],
  ['tanh', [Math.tanh, 1]],
  ['bitxor', [(a, b) => a ^ b, 2]],
  ['bitand', [(a, b) => a & b, 2]],
  ['bitor', [(a, b) => a | b, 2]],
  ['shiftleft', [(a, b) => a << b, 2]],
  ['shiftright', [(a, b) => a >> b, 2]],
  ['logicaland', [(a, b) => Number(Boolean(a) && Boolean(b)), 2]],
  ['logicalor', [(a, b) => Number(Boolean(a) || Boolean(b)), 2]],
  ['bitnot', [(a) => ~a, 1]],
  ['logicalnot', [(a) => Number(!a), 1]],
  ['sin', [Math.sin, 1]],
  ['cos', [Math.cos, 1]],
  ['tan', [Math.tan, 1]],
  ['pow', [Math.pow, 2]],
  ['min', [Math.min, 2]],
  ['max', [Math.max, 2]],
  ['round', [Math.round, 1]],
  ['floor', [Math.floor, 1]],
  ['ceil', [Math.ceil, 1]],
])
const precedence: Record<string, number> = { '+': 1, '-': 1, '*': 2, '/': 2, '%': 2, '^': 4 }
function binary(op: string, a: Expression, b: Expression): Expression {
  const l = a.affine,
    r = b.affine
  if (l && r) {
    if (op === '+') return affine(l.scale + r.scale, l.add + r.add)
    if (op === '-') return affine(l.scale - r.scale, l.add - r.add)
    if (op === '*' && (!l.scale || !r.scale))
      return affine(l.scale * r.add + r.scale * l.add, l.add * r.add)
    if (op === '/' && r.scale === 0 && r.add !== 0) return affine(l.scale / r.add, l.add / r.add)
  }
  const operations: Record<string, (x: number, y: number) => number> = {
    '+': (x, y) => x + y,
    '-': (x, y) => x - y,
    '*': (x, y) => x * y,
    '/': (x, y) => x / y,
    '%': (x, y) => x % y,
    '^': (x, y) => x ** y,
  }
  const result: Expression = { evaluate: (x) => operations[op](a.evaluate(x), b.evaluate(x)) }
  if (l?.scale === 0 && r?.scale === 0) return affine(0, result.evaluate(0))
  const c = r?.scale === 0 ? r.add : undefined
  const d = l?.scale === 0 ? l.add : undefined
  function inverse(
    input: Expression,
    numeric: (y: number) => number,
    syntax?: (v: string) => string,
  ) {
    if (input.invert) result.invert = (y) => input.invert!(numeric(y))
    if (input.inverseFormula && syntax)
      result.inverseFormula = (v) => {
        if (v.length > 1024) throw Error('Symbolic inverse exceeds the expression size limit')
        return input.inverseFormula!(syntax('(' + v + ')'))
      }
  }
  if (a.invert && c !== undefined) {
    if (op === '+')
      inverse(
        a,
        (y) => y - c,
        (v) => v + '-(' + c + ')',
      )
    if (op === '-')
      inverse(
        a,
        (y) => y + c,
        (v) => v + '+(' + c + ')',
      )
    if (op === '*' && c !== 0)
      inverse(
        a,
        (y) => y / c,
        (v) => v + '/(' + c + ')',
      )
    if (op === '/' && c !== 0)
      inverse(
        a,
        (y) => y * c,
        (v) => v + '*(' + c + ')',
      )
    if (op === '^' && Number.isInteger(c) && Math.abs(c % 2) === 1) {
      // Subtract the negative half-wave root so the expression also covers negative odd roots.
      const root = (v: string) =>
        '(pow((abs(' +
        v +
        ')+' +
        v +
        ')/2,' +
        1 / Math.abs(c) +
        ')-pow((abs(' +
        v +
        ')-' +
        v +
        ')/2,' +
        1 / Math.abs(c) +
        '))'
      inverse(
        a,
        (y) => Math.sign(y) * Math.abs(y) ** (1 / c),
        (v) => (c > 0 ? root(v) : '1/' + root(v)),
      )
    }
  }
  if (b.invert && d !== undefined) {
    if (op === '+')
      inverse(
        b,
        (y) => y - d,
        (v) => v + '-(' + d + ')',
      )
    if (op === '-')
      inverse(
        b,
        (y) => d - y,
        (v) => '(' + d + ')-' + v,
      )
    if (op === '*' && d !== 0)
      inverse(
        b,
        (y) => y / d,
        (v) => v + '/(' + d + ')',
      )
    if (op === '/' && d !== 0)
      inverse(
        b,
        (y) => d / y,
        (v) => '(' + d + ')/' + v,
      )
    if (op === '^' && d > 0 && d !== 1)
      inverse(
        b,
        (y) => Math.log(y) / Math.log(d),
        (v) => 'ln(' + v + ')/ln(' + d + ')',
      )
  }
  return result
}
export type ExpressionDialect = 'native' | 'asam' | 'asam-legacy'
const cInfix: Record<string, string> = {
  '|': 'bitor',
  '^': 'bitxor',
  '&': 'bitand',
  '<<': 'shiftleft',
  '>>': 'shiftright',
  '&&': 'logicaland',
  '||': 'logicalor',
}
const cPrefix: Record<string, string> = { '~': 'bitnot', '!': 'logicalnot' }
const cPrecedence: Record<string, number> = {
  '||': 1,
  '&&': 2,
  '|': 3,
  '^': 4,
  '&': 5,
  '<<': 6,
  '>>': 6,
  '+': 7,
  '-': 7,
  '*': 8,
  '/': 8,
  '%': 8,
}
const asamOperators = new Map(Object.entries(cInfix).map(([op, name]) => [name, op]))
const cache = new Map<string, Expression>()
export function compileExpression(
  source: string,
  dialect: ExpressionDialect = 'native',
  multipleInputs = false,
): Expression {
  const key = dialect + (multipleInputs ? ':multi:' : ':') + source
  const known = cache.get(key)
  if (known) return known
  if (source.length > 4096) throw new Error('Equation exceeds 4096 characters')
  const modern = dialect === 'asam'
  const order = modern ? cPrecedence : precedence
  const pattern =
    /\s+|(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?|[a-z_][a-z_0-9]*|\*\*|&&|\|\||<<|>>|[()+*/^%&,|!~<>-]/iy
  const tokens: string[] = []
  for (let at = 0; at < source.length; ) {
    pattern.lastIndex = at
    const m = pattern.exec(source)
    if (!m) throw new Error('Unsupported equation syntax at character ' + at)
    if (m[0].trim()) tokens.push(m[0].toLowerCase().replace('**', modern ? '**' : '^'))
    at = pattern.lastIndex
  }
  let pos = 0
  function take(want: string) {
    if (tokens[pos++] !== want) throw new Error('Expected ' + want + ' in equation')
  }
  function call(name: string, args: Expression[]): Expression {
    const spec = functions.get(name)
    if (!spec || args.length !== spec[1])
      throw Error('Unknown function or wrong argument count for ' + name)
    const inverse = args[0].invert,
      undo = spec[2],
      inverseFormula = args[0].inverseFormula
    const symbolic: Record<string, (v: string) => string> = {
      sqrt: (v) => 'pow((' + v + '),2)',
      exp: (v) => 'ln(' + v + ')',
      ln: (v) => 'exp(' + v + ')',
      log: (v) => 'pow(10,' + v + ')',
      log10: (v) => 'pow(10,' + v + ')',
    }
    const value =
      name === 'pow'
        ? binary('^', args[0], args[1])
        : {
            evaluate: (x: number) => spec[0](...args.map((arg) => arg.evaluate(x))),
            invert: undo && inverse ? (y: number) => inverse(undo(y)) : undefined,
            inverseFormula:
              inverseFormula && Object.hasOwn(symbolic, name)
                ? (v: string) => inverseFormula(symbolic[name](v))
                : undefined,
          }
    const external = name === 'ln' ? 'log' : name === 'log' ? 'log10' : name
    const infix = asamOperators.get(name)
    const prefix = name === 'bitnot' ? '~' : name === 'logicalnot' ? '!' : undefined
    const standard = [
      'abs',
      'sqrt',
      'exp',
      'ln',
      'log',
      'log10',
      'sin',
      'cos',
      'tan',
      'asin',
      'acos',
      'atan',
      'sinh',
      'cosh',
      'tanh',
      'pow',
    ].includes(name)
    let asap2: string | undefined
    if (args.every((arg) => arg.asap2)) {
      if (infix) asap2 = '(' + args[0].asap2 + infix + args[1].asap2 + ')'
      else if (prefix) asap2 = '(' + prefix + args[0].asap2 + ')'
      else if (standard) asap2 = external + '(' + args.map((arg) => arg.asap2).join(',') + ')'
    }
    return { ...value, native: name + '(' + args.map((a) => a.native).join(',') + ')', asap2 }
  }
  function parse(min: number, depth: number): Expression {
    if (depth > 64) throw new Error('Equation nesting exceeds 64 levels')
    const next = tokens[pos++]
    let value: Expression
    if (next === '+' || next === '-') {
      const arg = parse(modern ? 9 : 3, depth + 1)
      value =
        next === '-'
          ? {
              ...binary('*', affine(0, -1), arg),
              native: '(-' + arg.native + ')',
              asap2: arg.asap2 && '(-' + arg.asap2 + ')',
            }
          : arg
    } else if (modern && Object.hasOwn(cPrefix, next))
      value = call(cPrefix[next], [parse(9, depth + 1)])
    else if (next === '(') {
      value = parse(0, depth + 1)
      take(')')
    } else if (next === 'x' || next === 'x1' || (multipleInputs && /^x[1-9]\d*$/.test(next))) {
      const symbol = multipleInputs ? next.toUpperCase() : 'X'
      value = { ...affine(1, 0), native: symbol, asap2: symbol === 'X' ? 'X1' : symbol }
    } else if (next === 'pi')
      value = { ...affine(0, Math.PI), native: 'pi', asap2: String(Math.PI) }
    else if (next && Number.isFinite(Number(next)))
      value = { ...affine(0, Number(next)), native: next, asap2: next }
    else {
      if (dialect === 'asam-legacy' && next === 'log')
        throw Error('ASAP2 before 1.6 does not specify a base for log()')
      const name = modern && next === 'log' ? 'ln' : next
      if (!functions.has(name)) throw new Error('Unknown equation term ' + (next ?? '(end)'))
      take('(')
      const args = [parse(0, depth + 1)]
      while (tokens[pos] === ',') {
        pos++
        args.push(parse(0, depth + 1))
      }
      take(')')
      value = call(name, args)
    }
    while (pos < tokens.length && (order[tokens[pos]] ?? -1) >= min) {
      const op = tokens[pos++],
        priority = order[op]
      const right = parse(priority + (op === '^' && !modern ? 0 : 1), depth + 1)
      if (modern && Object.hasOwn(cInfix, op)) value = call(cInfix[op], [value, right])
      else if (op === '^') value = call('pow', [value, right])
      else
        value = {
          ...binary(op, value, right),
          native: '(' + value.native + op + right.native + ')',
          asap2:
            op !== '%' && value.asap2 && right.asap2
              ? '(' + value.asap2 + op + right.asap2 + ')'
              : undefined,
        }
    }
    return value
  }
  const result = parse(0, 0)
  if (pos !== tokens.length) throw new Error('Unexpected equation term ' + tokens[pos])
  if (cache.size >= 1024) cache.clear()
  cache.set(key, result)
  return result
}
