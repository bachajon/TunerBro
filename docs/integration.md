# Embedding the calibration editor

Copy the `embed/` directory from a TunerBro site build into your app’s static assets. It includes the JavaScript runtime, worker, stylesheets, license and notices. Everything runs locally.

To build from a source checkout, pin a commit and run `npm ci && npm run build`. Run `node scripts/copy-embed.mjs /path/to/host/webui/static/tunerbro` to install the ESM runtime and its assets. For the classic-script example below, also copy `editor.iife.js` from `packages/editor/dist`. Both builds expose the same mount function.

Add a mount element inside your Tune page. Keep the page’s routing and visibility handling, and load your integration code under the host’s existing Content Security Policy.

```html
<div id="tune-editor"></div>
<script src="/static/tunerbro/editor.iife.js"></script>
<script src="/static/tune-host.js"></script>
```

The editor’s stylesheet is scoped to its shadow root. The example mounts it alongside YamaFlash’s Tailwind/daisyUI stylesheet. Open the demo, edit a cell and choose **Save image → Send to Write**. The example displays the filename, image size and number of changed bytes the host receives. [Classic-script example](../examples/plain-host/index.html) · [Example host code](../examples/plain-host/host.js)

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

YamaFlash and YotaFlash set `flashShell: { imageHint, introduction, dropHint }` to use the compact Tune toolbar and centered BIN picker. The toolbar renders in the host document and uses its daisyUI button classes and theme colors. The editing workspace stays in the shadow root. Ship `flash-shell.css` alongside `editor.css`. The flash apps give the mount element the `tb-flash-mount` class so the workspace fills the desktop viewport below their navigation bar. The flashing apps start with the classic table colors, and **More tune actions → Preferences** opens the palette selector.

Mark an action with `toolbar: 'save'` to use it for **Save BIN** on supported images. Other images use raw BIN export. An action marked `toolbar: 'send'` gets its own button and follows its availability predicate. Both buttons open the existing export review. **More tune actions → Export raw BIN** always opens the regular export review for the current image.

An optional `resolveDefinition({bytes, detection, signal})` hook can return `{file, extraItems?}` for a detected image. The editor invokes it for local file, drop and programmatic opens. A selected EPK-matched pack takes priority. The demo supplies its own layout. The editor parses returned files in its worker, checks the file mapping and includes any extra items in the same validation. An unavailable or mismatched host definition leaves the BIN open for inspection and manual import. **Definitions** lets users restore the host layout or download its original file. Abort the host fetch with the supplied signal when another file replaces the request.

Save actions receive independent copies of the current and originally opened bytes. Use `available(detection, demo)` to scope an action, `confirmLabel` for the review button and `marksSaved` for an action that saves the reviewed image. An optional `listPatches({name, bytes, original}, signal)` hook supplies named patch states, related tables, and optional apply and revert callbacks. Each callback returns byte spans for a single undoable transaction. Closing the dialog or editing a newer revision invalidates an outstanding result.

YamaFlash can supply its local Ténéré XDF and two fan parameters. Its host save action requests sum32 correction for full images. YotaFlash checks the BIN against its own XDF before supplying it, and uses its local CUW service for calibration toggles. Its **Open in Tune** action passes a completed read to the editor. Its **Send to Read & Write** action gives the original and edited BIN to the host finalizer before loading the checked file into Read & Write. The user starts any write separately.

## License and source

TunerBro uses the GNU Affero General Public License v3.0 or later. Ship the license and third-party notices alongside the runtime, and pin the TunerBro source revision used for each build. If users interact with your modified version over a network, section 13 requires you to prominently offer those users its corresponding source at no charge. [Full license](../LICENSE) · [Third-party notices](../NOTICE)
