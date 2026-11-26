# Embedding the calibration editor

Build once with `npm ci && npm run build`. Copy the contents of `packages/editor/dist` into the host’s embedded static tree at `webui/static/tunerbro/`. Keep the directory structure. The classic script resolves the worker, stylesheet, fonts and pack files beside itself. The ESM build exports the same mount function. Install the entire distribution for an offline host.

Replace the contents of `<main data-page="tune">` with a mount element. Retain the main element, hash routing and visibility handling. Load the integration code from a local file under the host's existing Content Security Policy.

```html
<div id="tune-editor"></div>
<script src="/static/tunerbro/editor.iife.js"></script>
<script src="/static/tune-host.js"></script>
```

The mount element receives a shadow root inside a private wrapper. Its stylesheet does not target the host. The example deliberately loads YamaFlash's compiled Tailwind/daisyUI stylesheet on the parent document. From the repository root, use `python3 -m http.server 8080 --bind 127.0.0.1` after the build and visit `/examples/plain-host/` on that server. [Classic-script example](../examples/plain-host/index.html)

## Mount API

```js
const editor = Tunerbro.mountTuneEditor(document.querySelector('#tune-editor'), {
  theme: 'system',
  persistence: 'none',
  actions: [{
    id: 'read-write',
    label: 'Send to Read & Write',
    async run({ name, bytes }) {
      await setWriteImage(name, bytes.slice().buffer)
      location.hash = '#/rw'
    },
  }],
})

const detachLog = editor.on('log', message => activityLog(message))
await editor.open('read.bin', imageBytes)
await editor.loadDefinition(definitionFile)
const editedBytes = await editor.getImage()
```

This example's `activityLog` denotes the host's existing activity sink. Mount with an empty action list when the host has no write flow. An action receives the exact edited image after save review. **A host that writes the ECU must correct and verify its required checksums in its own write workflow.** Opening or downloading an image and sending it to a host each preserve all bytes outside the user's edits.

| API | Contract |
| --- | --- |
| `open(name, bytes)` | Accepts an ArrayBuffer or Uint8Array, including subarray views. The editor takes an independent copy. A failed open keeps the previous session. |
| `loadDefinition(file, includes?, offset?)` | Imports an XDF, A2L or native JSON against the current image. Supply include texts or selected files for local A2L sidecars. An explicit signed offset maps definition addresses to file offsets. |
| `getImage()` | Resolves to a fresh Uint8Array of the edited BIN at its original length. |
| `on(event, listener)` | Returns an unsubscribe function. `change` identifies open, definition and edit events. `dirty` is a boolean. `log` and `error` provide strings. |
| `destroy()` | Unmounts the editor, removes listeners and terminates in-flight workers. |

Optional `assetsUrl` points at a same-origin asset directory. The `platforms` array replaces default detectors when supplied. A detector returns platform, calibration identity, size, shape and address mapping. Supply `definitionPacks` with EPK metadata to match custom definitions. `theme` accepts system, light or dark. With no persistence option the user can opt in. An explicit `none` or `indexeddb` sets the embedding host's policy. A host replacing an open image programmatically should consult the `dirty` event before discarding a session.

## YotaFlash

1. Remove `tune.js`, `tunedefs.js`, `tuneplot.js` and `tunehex.js` from the Tune page and its script list. Retain the parent app, navigation, shared `style.css`, read/download control and Read & Write page.
2. In `webui/backend.go`, add the local integration script to the static allowlist. Serve the embedded `/static/tunerbro/` subtree with Go's file server. The existing `//go:embed static` picks up that directory. Serve JavaScript with a JS MIME type, CSS as text/css and fonts as font/woff2. The current same-origin script, style and fetch policy supports the embed.
3. Replace the old `#totune` handler in the removed tune script. Read the completed download via its existing same-origin URL, pass its filename and ArrayBuffer to `editor.open`, then select `#/tune`. Preserve the host's error reporting and unsaved-edit handling.

```js
document.getElementById('totune').addEventListener('click', async () => {
  const link = document.getElementById('download')
  try {
    const response = await fetch(link.href)
    if (!response.ok) throw Error('Could not read the finished download')
    await editor.open(link.download || 'dump.bin', await response.arrayBuffer())
    location.hash = '#/tune'
  } catch (error) {
    toast(String(error), 'error')
  }
})
```

4. For return handoff, use the action in the mount example. `setWriteImage(name, arrayBuffer)` in `webui/static/app.js` loads the candidate into Read & Write and requests the host's plan. Confirm the writer can correct or explicitly handle an edited BIN before enabling this handoff for users. The standalone CLI's `-fix-checksum` and `-checksum-reference` remain host functionality.
5. Remove actor calls and handlers for `POST /api/tune/open`, `/finalize`, `/xdf/import`, `/xdf/export` and `GET /api/tune/xdf/builtin`. The editor reads or creates the definition directly. An integration that needs package-backed Toyota toggles must retain its existing CUW flow until there is an equivalent. The standalone editor has a reversible patch model and does not decode CUW. Remove `/api/tune/toggles`, `/toggles/apply` and `/toggles/revert` when that earlier UI flow is retired.
6. Remove the superseded Tune dispatch and unused `webui/tune.go` handlers after checking the remaining callers. Keep the Go packages and tests used by write planning, checksums, recovery, the CLI and CUW decoding.

## YamaFlash

1. Replace the Tune contents and remove the same four scripts plus `tunepatches.js`. Mount the classic bundle from the existing static handler. YamaFlash serves `/static/` as a subtree.
2. Remove Tune's POST handlers for open, finalize, XDF import and XDF export along with its GET handlers for `/api/tune/xdf` and `/api/tune/patches`. The static registry supplies the definition and the editor recognizes supported reversible patches locally.
3. The present YamaFlash web UI has no Read & Write handoff. Embed with no actions and keep **Download BIN**. Its CLI and any future flashing path own sum32 correction, device identification, transfer encoding and hardware access.
4. Keep the Go packages and checks required elsewhere. The editor distinguishes full flash and plain application images before mapping the bundled definition.

The checked-in projects have separate licenses. TunerBro currently uses GPL-3.0-or-later. The owner still needs to choose the distribution license for a host release that includes the editor. No host source changes are required to run this example.
