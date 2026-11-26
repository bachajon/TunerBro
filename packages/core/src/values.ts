// SPDX-License-Identifier: GPL-3.0-or-later
import type { Axis, Format, MapItem } from './model'
import {compileExpression} from './expression'

export function dataView(bytes:Uint8Array){return new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)}
export function cellOffset(m:MapItem,row:number,col:number,plane=0,delta=0){
  if(!Number.isInteger(row)||!Number.isInteger(col)||!Number.isInteger(plane)||row<0||col<0||plane<0||
    row>=m.y.count||col>=m.x.count||plane>=(m.z?.count??1)) throw new RangeError('Cell outside '+m.name)
  return m.data.offset+row*m.data.rowStride+col*m.data.colStride+plane*(m.data.planeStride??0)+delta
}
export function readRaw(v:DataView,f:Format,off:number):number{
  if(!Number.isSafeInteger(off)) throw new RangeError('Invalid byte offset')
  if(f.float && f.bits===64) return v.getFloat64(off,!f.big)
  if(f.float && f.bits===32) return v.getFloat32(off,!f.big)
  if(f.bits===8) return f.signed?v.getInt8(off):v.getUint8(off)
  if(f.bits===16) return f.signed?v.getInt16(off,!f.big):v.getUint16(off,!f.big)
  if(f.bits===32) return f.signed?v.getInt32(off,!f.big):v.getUint32(off,!f.big)
  throw new Error('Unsupported numeric storage')
}
export function writeRaw(v:DataView,f:Format,off:number,raw:number){
  if(!Number.isFinite(raw)||!Number.isSafeInteger(off)) throw new Error('Invalid numeric write')
  if(f.float && f.bits===64) v.setFloat64(off,raw,!f.big)
  else if(f.float && f.bits===32) v.setFloat32(off,raw,!f.big)
  else if(f.bits===8) v.setUint8(off,raw)
  else if(f.bits===16) v.setUint16(off,raw,!f.big)
  else if(f.bits===32) v.setUint32(off,raw,!f.big)
  else throw new Error('Unsupported numeric storage')
}
function tableValue(pairs:[number,number][],x:number,interpolate:boolean):number{
  if(!pairs.length) return NaN
  if(x<=pairs[0][0]) return pairs[0][1]
  for(let i=1;i<pairs.length;i++){
    const [next,value]=pairs[i], [prev,last]=pairs[i-1]
    if(x===next) return value
    if(x<next) return interpolate ? last+(value-last)*(x-prev)/(next-prev) : last
  }
  return pairs[pairs.length-1][1]
}
export function shown(f:Format,raw:number,limits?:[number,number]):number{
  const conv=f.conversion
  if(conv?.kind==='table') return tableValue(conv.pairs,raw,conv.interpolate)
  if(conv?.kind==='verbal') return raw
  if(conv?.kind==='rational'){
    const [a,b,c,d,e,g]=conv.coefficients
    const A=a-raw*d,B=b-raw*e,C=c-raw*g
    if(A===0) return B===0?NaN:-C/B
    const disc=B*B-4*A*C
    if(disc<0) return NaN
    const roots=[...new Set([(-B+Math.sqrt(disc))/(2*A),(-B-Math.sqrt(disc))/(2*A)])]
    const valid=roots.filter(p=>(!limits||(p>=limits[0]&&p<=limits[1])) && d*p*p+e*p+g!==0)
    return valid.length===1?valid[0]:NaN
  }
  if(f.math) return compileExpression(f.math).evaluate(raw)
  return raw*(f.scale??1)+(f.add??0)
}
export function readOnlyReason(m:MapItem):string|undefined{
  if(m.readOnly) return m.readOnly
  if(m.kind==='measurement') return 'Measurements are read-only'
  if(m.kind==='ascii') return 'Text data uses a dedicated text editor'
  if(m.data.bits===64 && !m.data.float) return '64-bit integer editing requires exact integer storage'
  if(m.data.math){
    try{if(!compileExpression(m.data.math).invert) return 'Conversion has no unique inverse'}
    catch(e){return String(e)}
  }
  if(m.data.scale===0 && !m.data.conversion) return 'Constant conversion has no inverse'
  return undefined
}
function stored(f:Format,physical:number){
  const conv=f.conversion
  if(conv?.kind==='rational'){
    const [a,b,c,d,e,g]=conv.coefficients
    return (a*physical*physical+b*physical+c)/(d*physical*physical+e*physical+g)
  }
  if(conv?.kind==='table'){
    const inv=conv.pairs.map(([a,b]):[number,number]=>[b,a])
    const trend=Math.sign((inv.at(-1)?.[0]??0)-(inv[0]?.[0]??0))
    if(inv.some(([v],i)=>i>0 && Math.sign(v-inv[i-1][0])!==trend)||!trend) throw new Error('Table conversion has no unique inverse')
    if(!conv.interpolate) {
      const match=inv.find(([v])=>physical===v)
      if(!match) throw new Error('Choose a defined table value')
      return match[1]
    }
    return tableValue(trend<0?inv.reverse():inv,physical,true)
  }
  if(conv?.kind==='verbal') return physical
  if(f.math){
    const inv=compileExpression(f.math).invert
    if(!inv) throw new Error('Conversion has no unique inverse')
    return inv(physical)
  }
  return (physical-(f.add??0))/(f.scale??1)
}
function shift(mask:number){return 31-Math.clz32((mask&-mask)>>>0)}
export function readCell(v:DataView,m:MapItem,at:number):number{
  let raw=readRaw(v,m.data,at)
  if(m.kind==='flag') return +((raw & (m.mask??1))!==0)
  if(m.mask) raw=((raw&m.mask)>>>0)/2**shift(m.mask)
  return shown(m.data,raw/2**(m.shift??0),m.limits)
}
export function rawForCell(m:MapItem,want:number,old:number):number{
  const why=readOnlyReason(m)
  if(why) throw new Error(why)
  if(!Number.isFinite(want)) throw new Error('Enter a finite value')
  if(m.kind==='flag') return (want?old|(m.mask??1):old&~(m.mask??1))>>>0
  if(m.limits) want=Math.max(m.limits[0],Math.min(m.limits[1],want))
  let raw=stored(m.data,want)*2**(m.shift??0)
  if(m.data.float) {
    if(m.data.bits===32) raw=Math.fround(raw)
    if(!Number.isFinite(raw)) return old
    return raw
  }
  if(!Number.isFinite(raw)) throw new Error('Value lies outside the conversion domain')
  const lo=m.data.signed?-(2**(m.data.bits-1)):0
  const hi=m.data.signed?2**(m.data.bits-1)-1:2**m.data.bits-1
  if(m.mask){
    const step=2**shift(m.mask)
    const field=Math.max(0,Math.min((m.mask>>>0)/step,Math.round(raw)))
    return ((old & ~m.mask) | (field*step & m.mask))>>>0
  }
  return Math.max(lo,Math.min(hi,Math.round(raw)))
}
export function axisValue(v:DataView,a:Axis,i:number,delta=0){
  if(a.labels) return a.labels[i]
  return shown(a,readRaw(v,a,a.offset+i*a.stride+delta))
}
export function formatValue(f:Format,value:number){
  if(f.conversion?.kind==='verbal'){
    const entry=f.conversion.ranges.find(([lo,hi])=>value>=lo&&value<=hi)
    if(entry) return entry[2]
  }
  return Number.isFinite(value)?String(Number(value.toFixed(Math.min(15,Math.max(0,f.digits??0))))):'—'
}
export function checkItem(m:MapItem,size:number,delta=0){
  if(!Number.isSafeInteger(delta)) throw new Error('Invalid address mapping')
  const check=(off:number,length:number)=>{
    if(!Number.isSafeInteger(off)||off<0||off+length>size) throw new Error(m.name+' exceeds image bounds')
  }
  for(const a of [m.x,m.y,...(m.z?[m.z]:[])]){
    if(!Number.isSafeInteger(a.count)||a.count<1||!Number.isSafeInteger(a.stride)||a.stride<0) throw new Error(m.name+' has invalid axis dimensions')
    if(!a.labels){check(a.offset+delta,a.bits/8);check(a.offset+delta+(a.count-1)*a.stride,a.bits/8)}
    else if(a.labels.length!==a.count) throw new Error(m.name+' has incomplete axis labels')
  }
  for(const step of [m.data.rowStride,m.data.colStride,m.data.planeStride??0]){
    if(!Number.isSafeInteger(step)||step<0) throw new Error(m.name+' has an invalid stride')
  }
  check(m.data.offset+delta,m.data.bits/8)
  check(cellOffset(m,m.y.count-1,m.x.count-1,(m.z?.count??1)-1,delta),m.data.bits/8)
}
