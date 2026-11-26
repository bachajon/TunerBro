// SPDX-License-Identifier: GPL-3.0-or-later
import type {Axis,DefinitionPack,MapItem} from '../packages/core/src/model'
import {yamaha} from '../packages/core/src/platforms'
/** Generated geometry and cells. Contains no bytes copied from an ECU image. */
export function demo(){
  const bytes=new Uint8Array(0x1f0000),v=new DataView(bytes.buffer)
  v.setUint32(0x1efef0,0x10000,true);v.setUint32(0x1efef4,0x1ffef7,true)
  const axis=(labels:number[],unit:string,name:string):Axis=>({count:labels.length,labels,unit,name,bits:16,offset:0,stride:0})
  const x=axis([0,2,5,8,12,18,25,35,45,55,65,75,85,100],'%','Throttle position')
  const y=axis([800,1200,1800,2400,3000,3600,4200,5000,6000,7200],'rpm','Engine speed')
  const items:MapItem[]=[]
  for(let mode=1;mode<=4;mode++) for(let gear=0;gear<=6;gear++){
    const offset=0x4000+items.length*0x200
    const m:MapItem={id:'etv-'+mode+'-'+gear,name:'ETV / Mode '+mode+' / Gear '+gear,kind:'table',origin:'builtin',address:offset,category:'Electronic throttle',x,y,
      data:{bits:16,scale:0.1,digits:1,unit:'%',offset,colStride:2,rowStride:x.count*2},note:'Generated throttle opening by engine speed and throttle position.'}
    for(let r=0;r<y.count;r++) for(let c=0;c<x.count;c++){
      const n=(0.095+0.86*(c/(x.count-1))**(1.25-mode*0.12))*(0.48+0.5*Math.sin((r+1)/(y.count+2)*Math.PI*0.85))+(gear+mode)*0.002
      v.setUint16(offset+r*m.data.rowStride+c*2,Math.round(n*1000),true)
    }
    items.push(m)
  }
  for(const [index,name] of ['Ignition advance','Fuel enrichment','Idle target'].entries()){
    const offset=0x9000+index*0x200
    items.push({...items[0],id:'demo-'+index,name,category:['Ignition','Fuel','Idle control'][index],address:offset,
      data:{...items[0].data,offset,unit:['°','%','rpm'][index]}})
    for(let r=0;r<y.count;r++) for(let c=0;c<x.count;c++) v.setUint16(offset+(r*x.count+c)*2,100+index*150+4*r+c*6,true)
  }
  const pack:DefinitionPack={version:1,name:'Demo calibration',regionSize:bytes.length,items}
  return {bytes:yamaha.checksum.fix(bytes,yamaha.detect(bytes)!),pack,name:'studio-demo.bin'}
}
