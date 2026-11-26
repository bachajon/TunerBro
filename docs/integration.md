# Embedding the calibration editor

Build from a pinned source commit with `npm ci && npm run build`. Run `node scripts/copy-embed.mjs /path/to/host/webui/static/tunerbro` to install the ESM runtime, fonts and notices. For a classic-script host, also copy `editor.iife.js` from `packages/editor/dist`. The classic script resolves the worker, stylesheet and fonts beside itself. The ESM build exports the same mount function. The installed files work offline.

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

## Host integrations

Set `hostName` to display the host’s Tune heading and a “powered by tunerbro” link throughout the editor. Set `accent` to `yamaha` or `toyota` for the initial palette. The embedded landing page offers a BIN picker and the synthetic demo.

YamaFlash and YotaFlash set `flashShell: { imageHint, introduction, dropHint }` to use the compact Tune toolbar and centered BIN picker. The toolbar renders in the host document and uses its daisyUI button classes and theme colors. The editing workspace stays in the shadow root. Ship `flash-shell.css` alongside `editor.css`. The flashing apps start with the classic table colors, and **More tune actions → Preferences** opens the palette selector.

Mark an action with `toolbar: 'save'` to use it for **Save BIN** on supported images. Other images use raw BIN export. An action marked `toolbar: 'send'` gets its own button and follows its availability predicate. Both buttons open the existing export review. **More tune actions → Export raw BIN** always opens the regular export review for the current image.

An optional `resolveDefinition({bytes, detection, signal})` hook can return `{file, extraItems?}` for a detected image. The editor invokes it for local file, drop and programmatic opens. A selected EPK-matched pack takes priority. The demo supplies its own layout. The editor parses returned files in its worker, checks the file mapping and includes any extra items in the same validation. An unavailable or mismatched host definition leaves the BIN open for inspection and manual import. **Definitions** lets users restore the host layout or download its original file. Abort the host fetch with the supplied signal when another file replaces the request.

Save actions receive independent copies of the current and originally opened bytes. Use `available(detection, demo)` to scope an action, `confirmLabel` for the review button and `marksSaved` for an action that saves the reviewed image. An optional `listPatches({name, bytes, original}, signal)` hook supplies named patch states, related tables, and optional apply and revert callbacks. Each callback returns byte spans for a single undoable transaction. Closing the dialog or editing a newer revision invalidates an outstanding result.

YamaFlash can supply its local Ténéré XDF and two fan parameters. Its host save action requests sum32 correction for full images. YotaFlash checks the BIN against its own XDF before supplying it, and uses its local CUW service for calibration toggles. Its **Open in Tune** action passes a completed read to the editor. Its **Send to Read & Write** action gives the original and edited BIN to the host finalizer before loading the checked file into Read & Write. The user starts any write separately.

The editor carries its GPL-3.0-or-later license and third-party notices alongside the runtime. Pin the TunerBro source revision with each host’s bundled copy. The standalone site uses local file imports and its single demo.
