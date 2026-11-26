// SPDX-License-Identifier: GPL-3.0-or-later
const activity=document.getElementById('activity')
const editor=Tunerbro.mountTuneEditor(document.getElementById('editor'),{
  actions:[{id:'handoff',label:'Send to host',async run(image){activity.textContent='Received '+image.name+' · '+image.bytes.length+' bytes'}}],
})
editor.on('log',message=>{activity.textContent=message})
document.getElementById('host-button').onclick=()=>{activity.textContent='Host action received'}

