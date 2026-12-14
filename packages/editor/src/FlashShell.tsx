// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ComponentChildren } from 'preact'
import { useLayoutEffect, useRef } from 'preact/hooks'
import { PRODUCT_NAME, type Controller } from './controller'

export const sections = {
  maps: 'Maps',
  overview: 'Overview',
  constants: 'Constants',
  hex: 'Hex',
  changes: 'Diffs',
} as const
export type Section = keyof typeof sections
export type FlashMenu = 'definition' | 'patches' | 'more'

export function Credit() {
  return (
    <a
      class="tb-flash-credit"
      href="https://github.com/bachajon/tunerbro"
      target="_blank"
      rel="noopener noreferrer"
    >
      powered by {PRODUCT_NAME}
    </a>
  )
}

export function FlashShell(props: {
  c: Controller
  section: Section
  onSection: (section: Section) => void
  menu: FlashMenu | null
  onMenu: (menu: FlashMenu | null) => void
  panel: ComponentChildren
  metadata: string
  open: () => void
  demo: () => void
  history: (redo?: boolean) => void
  save: (action?: string) => void
  drop: (event: DragEvent) => void
  shortcuts: (event: KeyboardEvent) => void
}) {
  const { c, menu, onMenu } = props
  const views = Object.keys(sections) as Section[]
  const shell = c.options.flashShell!
  const s = c.session
  const menus = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>()
  useLayoutEffect(() => {
    if (!menu) return
    const outside = (event: Event) => {
      if (!event.composedPath().includes(menus.current!)) onMenu(null)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onMenu(null)
        trigger.current?.focus()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [menu, onMenu])
  const saveAction = c.options.actions?.find((a) => a.toolbar === 'save')
  const sendAction = c.options.actions?.find((a) => a.toolbar === 'send')
  const available = (a: NonNullable<typeof sendAction>) =>
    !!s && (!a.available || a.available(c.d, c.isDemo))
  const saveTarget = saveAction && available(saveAction) ? saveAction : undefined
  function menuButton(id: FlashMenu, name: string) {
    return (
      <div class="tb-flash-menu">
        <button
          type="button"
          class={'btn btn-sm ' + (id === 'more' ? 'btn-ghost' : 'btn-soft')}
          aria-label={name}
          aria-expanded={menu === id}
          title={name}
          onClick={(e) => {
            trigger.current = e.currentTarget
            onMenu(menu === id ? null : id)
          }}
        >
          {id === 'more' ? (
            <span aria-hidden="true">•••</span>
          ) : (
            <>
              {name}
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                <path d="m2 4 4 4 4-4" stroke="currentColor" stroke-width="1.5" />
              </svg>
            </>
          )}
        </button>
        {menu === id && (
          <div role="region" aria-label={name} class="tb-flash-dropdown">
            {props.panel}
          </div>
        )}
      </div>
    )
  }
  return (
    <div
      class={'tb-flash-shell' + (s ? '' : ' tb-flash-empty')}
      onDragOver={(e) => {
        if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
      }}
      onDrop={props.drop}
      onKeyDown={props.shortcuts}
    >
      <header class="tb-flash-toolbar" aria-label="Tune controls">
        <button type="button" class="btn btn-primary btn-sm" onClick={props.open}>
          Open BIN
        </button>
        <div class="tb-flash-file">
          <h1 title={s ? c.name : undefined}>
            {s ? c.name : 'No image open'}
            {c.unsaved && <span aria-label="Unsaved changes"> •</span>}
          </h1>
          <p title={s ? props.metadata : shell.imageHint}>{s ? props.metadata : shell.imageHint}</p>
        </div>
        <div
          class="join tb-flash-views"
          role="tablist"
          aria-label="Editor views"
          onKeyDown={(event) => {
            const i = views.indexOf(props.section)
            const target = {
              ArrowLeft: (i + views.length - 1) % views.length,
              ArrowRight: (i + 1) % views.length,
              Home: 0,
              End: views.length - 1,
            }[event.key]
            if (target === undefined || !s) return
            event.preventDefault()
            props.onSection(views[target])
            event.currentTarget.querySelectorAll('button')[target].focus()
          }}
        >
          {views.map((key) => (
            <button
              type="button"
              key={key}
              role="tab"
              tabIndex={props.section === key ? 0 : -1}
              class={'btn btn-sm join-item' + (s && key === props.section ? ' btn-active' : '')}
              disabled={!s}
              aria-selected={!!s && props.section === key}
              onClick={() => {
                onMenu(null)
                props.onSection(key)
              }}
            >
              {sections[key]}
            </button>
          ))}
        </div>
        <div class="join">
          <button
            class="btn btn-sm btn-ghost join-item"
            disabled={!s?.canUndo}
            onClick={() => props.history()}
          >
            Undo
          </button>
          <button
            class="btn btn-sm btn-ghost join-item"
            disabled={!s?.canRedo}
            onClick={() => props.history(true)}
          >
            Redo
          </button>
        </div>
        <div class="tb-flash-menus" ref={menus}>
          {menuButton('definition', 'Definitions')}
          {menuButton('patches', 'Toggles')}
          {menuButton('more', 'More tune actions')}
        </div>
        <div class="tb-flash-outputs">
          <button
            class="btn btn-soft btn-sm"
            disabled={!s}
            title={saveTarget?.label ?? 'Download the edited BIN'}
            onClick={() => props.save(saveTarget?.id)}
          >
            Save BIN
          </button>
          {sendAction && (
            <button
              class="btn btn-error btn-sm"
              disabled={!available(sendAction)}
              onClick={() => props.save(sendAction.id)}
            >
              {sendAction.label}
            </button>
          )}
        </div>
      </header>
      {!s && (
        <section class="tb-flash-welcome">
          <div>
            <svg
              width="40"
              height="40"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <path d="M3.75 6h3.75m3 0h9.75M3.75 12H15m3 0h2.25M3.75 18H8m3 0h9.25" />
              <circle cx="9" cy="6" r="1.5" />
              <circle cx="16.5" cy="12" r="1.5" />
              <circle cx="9.5" cy="18" r="1.5" />
            </svg>
            <h2>Tune a calibration</h2>
            <p>{shell.introduction}</p>
            <button class="btn btn-primary" onClick={props.open}>
              Open BIN
            </button>
            <small>{shell.dropHint}</small>
            <div class="tb-flash-links">
              <button type="button" onClick={props.demo}>
                Open demo
              </button>
              <span aria-hidden="true">·</span>
              <Credit />
            </div>
          </div>
        </section>
      )}
    </div>
  )
}
