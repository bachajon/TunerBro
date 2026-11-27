// SPDX-License-Identifier: AGPL-3.0-or-later
import {expect,it} from 'vitest'
import {compileExpression} from './expression'

it('folds affine XDF arithmetic symbolically and supports inverse operations',()=>{
  const linear=compileExpression('(X - 30) * 100 / 696')
  expect(linear.affine?.scale).toBeCloseTo(100/696)
  expect(linear.invert?.(linear.evaluate(123))).toBeCloseTo(123)
  expect(compileExpression('100/(X+2)').invert?.(10)).toBe(8)
  expect(compileExpression('X^2').invert).toBeUndefined()
  expect(compileExpression('-2^2+X').evaluate(6)).toBe(2)
  expect(compileExpression('SIN(X)').evaluate(0)).toBe(0)
})
it.each(['globalThis.alert(1)','X.constructor','X;1','x +','min()','0x01.save','x __proto__','constructor(X)'])('rejects unsafe or malformed syntax %s',s=>expect(()=>compileExpression(s)).toThrow())
