// SPDX-License-Identifier: GPL-3.0-or-later
import {EditSession,type Span} from './session'
export interface PatchRegion {offset:number;stock:string;applied:string}
export interface PatchSpec {id:string; name:string; note:string; regions:PatchRegion[]}
export const yamahaPatches:PatchSpec[]=[
  {id:'decel-fuel-cut',name:'Disable deceleration fuel cut',note:'Changes the switch and parameter block. Behaviour requires bench verification.',regions:[
    {offset:0x113325,stock:'d1',applied:'00'},{offset:0x11334c,stock:'80008020d28808',applied:'00000000000000'}]},
  {id:'top-speed-limiter',name:'Raise speed limiter',note:'Competition use on the owner’s vehicle.',regions:[{offset:0x11e8c2,stock:'6400',applied:'00a0'}]},
]
export type PatchSource = {kind:'bytes';patch:PatchSpec} | {kind:'package';name:string;resolve:(original:Uint8Array)=>Promise<PatchSpec>}
function hex(s:string){
  if(!/^(?:[\da-f]{2})+$/i.test(s)) throw new Error('Invalid patch byte string')
  return Uint8Array.from(s.match(/../g)!,v=>Number.parseInt(v,16))
}
function resolve(image:Uint8Array,spec:PatchSpec,delta:number){
  if(!spec.regions.length) throw new Error('Patch has no regions')
  return spec.regions.map(r=>{
    const offset=r.offset+delta,stock=hex(r.stock),applied=hex(r.applied)
    if(!Number.isSafeInteger(offset)||offset<0||offset+stock.length>image.length||stock.length!==applied.length) throw new Error('Patch layout exceeds the image')
    const matches=(bytes:Uint8Array)=>bytes.every((b,i)=>image[offset+i]===b)
    return {offset,stock,applied,isStock:matches(stock),isApplied:matches(applied)}
  })
}
export function patchState(image:Uint8Array,spec:PatchSpec,delta=0){
  try{
    const rows=resolve(image,spec,delta)
    if(rows.every(r=>r.isStock)) return 'stock'
    if(rows.every(r=>r.isApplied)) return 'applied'
    if(rows.every(r=>r.isStock||r.isApplied)) return 'partial'
  }catch{ /* An invalid range is incompatible with this image. */ }
  return 'incompatible'
}
export function applyPatch(session:EditSession,spec:PatchSpec,apply:boolean,delta=0){
  const spans:Span[]=[]
  for(const r of resolve(session.bytes,spec,delta)){
    if(!r.isStock&&!r.isApplied) throw new Error(spec.name+' has an incompatible region at 0x'+r.offset.toString(16))
    spans.push({offset:r.offset,bytes:apply?r.applied:r.stock})
  }
  return session.commit((apply?'Apply ':'Revert ')+spec.name,spans)
}
