// SPDX-License-Identifier: GPL-3.0-or-later
export interface Expression {
  evaluate(x: number): number
  invert?: (value: number) => number
  affine?: {scale:number; add:number}
}

function affine(scale:number, add:number): Expression {
  return {evaluate:x=>x*scale+add, affine:{scale,add}, invert:scale ? y=>(y-add)/scale : undefined}
}
const functions = new Map<string, [(...args:number[])=>number, number, ((n:number)=>number)?]>([
  ['abs',[Math.abs,1]], ['sqrt',[Math.sqrt,1,y=>y>=0 ? y*y : NaN]], ['exp',[Math.exp,1,Math.log]],
  ['ln',[Math.log,1,Math.exp]], ['log',[Math.log10,1,y=>10**y]], ['log10',[Math.log10,1,y=>10**y]],
  ['sin',[Math.sin,1]], ['cos',[Math.cos,1]], ['tan',[Math.tan,1]], ['pow',[Math.pow,2]],
  ['min',[Math.min,2]], ['max',[Math.max,2]], ['round',[Math.round,1]], ['floor',[Math.floor,1]], ['ceil',[Math.ceil,1]],
])
const precedence: Record<string,number> = {'+':1,'-':1,'*':2,'/':2,'%':2,'^':4}
function binary(op:string, a:Expression, b:Expression): Expression {
  const l=a.affine, r=b.affine
  if(l && r) {
    if(op==='+') return affine(l.scale+r.scale,l.add+r.add)
    if(op==='-') return affine(l.scale-r.scale,l.add-r.add)
    if(op==='*' && (!l.scale || !r.scale)) return affine(l.scale*r.add+r.scale*l.add,l.add*r.add)
    if(op==='/' && r.scale===0 && r.add!==0) return affine(l.scale/r.add,l.add/r.add)
  }
  const operations:Record<string,(x:number,y:number)=>number>={
    '+':(x,y)=>x+y,'-':(x,y)=>x-y,'*':(x,y)=>x*y,'/':(x,y)=>x/y,'%':(x,y)=>x%y,'^':(x,y)=>x**y,
  }
  const result:Expression={evaluate:x=>operations[op](a.evaluate(x),b.evaluate(x))}
  if (l?.scale===0 && r?.scale===0) return affine(0,result.evaluate(0))
  const c=r?.scale===0 ? r.add : undefined
  const d=l?.scale===0 ? l.add : undefined
  if(a.invert && c!==undefined){
    const undo=a.invert
    if(op==='+') result.invert=y=>undo(y-c)
    if(op==='-') result.invert=y=>undo(y+c)
    if(op==='*' && c!==0) result.invert=y=>undo(y/c)
    if(op==='/' && c!==0) result.invert=y=>undo(y*c)
    if(op==='^' && Number.isInteger(c) && Math.abs(c%2)===1) result.invert=y=>undo(Math.sign(y)*Math.abs(y)**(1/c))
  }
  if(b.invert && d!==undefined){
    const undo=b.invert
    if(op==='+') result.invert=y=>undo(y-d)
    if(op==='-') result.invert=y=>undo(d-y)
    if(op==='*' && d!==0) result.invert=y=>undo(y/d)
    if(op==='/' && d!==0) result.invert=y=>undo(d/y)
    if(op==='^' && d>0 && d!==1) result.invert=y=>undo(Math.log(y)/Math.log(d))
  }
  return result
}
const cache=new Map<string,Expression>()
export function compileExpression(source:string):Expression {
  const known=cache.get(source)
  if(known) return known
  if(source.length>4096) throw new Error('Equation exceeds 4096 characters')
  const pattern=/\s+|(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?|[a-z_][a-z_0-9]*|\*\*|[()+*/^%,-]/iy
  const tokens:string[]=[]
  for(let at=0;at<source.length;){
    pattern.lastIndex=at
    const m=pattern.exec(source)
    if(!m) throw new Error('Unsupported equation syntax at character '+at)
    if(m[0].trim()) tokens.push(m[0].toLowerCase().replace('**','^'))
    at=pattern.lastIndex
  }
  let pos=0
  function take(want:string){if(tokens[pos++]!==want) throw new Error('Expected '+want+' in equation')}
  function parse(min:number,depth:number):Expression {
    if(depth>64) throw new Error('Equation nesting exceeds 64 levels')
    const next=tokens[pos++]
    let value:Expression
    if(next==='+' || next==='-'){
      value=parse(3,depth+1)
      if(next==='-') value=binary('*',affine(0,-1),value)
    }else if(next==='('){value=parse(0,depth+1);take(')')}
    else if(next==='x'||next==='x1') value=affine(1,0)
    else if(next==='pi') value=affine(0,Math.PI)
    else if(next && Number.isFinite(Number(next))) value=affine(0,Number(next))
    else {
      const spec=functions.get(next)
      if(!spec) throw new Error('Unknown equation term '+(next??'(end)'))
      take('(')
      const args=[parse(0,depth+1)]
      while(tokens[pos]===','){pos++;args.push(parse(0,depth+1))}
      take(')')
      if(args.length!==spec[1]) throw new Error('Wrong argument count for '+next)
      const inverse=args[0].invert, undo=spec[2]
      value={evaluate:x=>spec[0](...args.map(arg=>arg.evaluate(x))),invert:undo&&inverse ? y=>inverse(undo(y)) : undefined}
    }
    while(pos<tokens.length && (precedence[tokens[pos]]??-1)>=min){
      const op=tokens[pos++], priority=precedence[op]
      value=binary(op,value,parse(priority+(op==='^'?0:1),depth+1))
    }
    return value
  }
  const result=parse(0,0)
  if(pos!==tokens.length) throw new Error('Unexpected equation term '+tokens[pos])
  if(cache.size>=1024) cache.clear()
  cache.set(source,result)
  return result
}
