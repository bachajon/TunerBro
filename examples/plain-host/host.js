// SPDX-License-Identifier: AGPL-3.0-or-later
const stagedImage = document.querySelector('#staged-image')

function previewWrite({ name, bytes, original }) {
  let changed = 0
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] !== original[i]) changed++
  }
  stagedImage.textContent = `${name} · ${bytes.length} bytes · ${changed} changed`
}

Tunerbro.mountTuneEditor(document.querySelector('#editor'), {
  hostName: 'Example',
  actions: [{ id: 'write', label: 'Send to Write', run: previewWrite }],
})
