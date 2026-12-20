import {
  app,
  BrowserWindow,
  dialog,
  Menu,
  nativeImage,
  type MenuItemConstructorOptions
} from 'electron'
import { join } from 'node:path'
import { DEFAULT_APPEARANCE } from '@sema/shared'
import { applyAppearance, currentChrome } from './appearance'
import { createProfileStore } from './profile/profile-store'
import { migrateImprovementModes } from './documents/migrate-improvement-modes'
import { migrateWorkingDraftHardBreaks } from './documents/migrate-working-drafts'
import { registerIpc } from './ipc'
import { decideQuit, quitChoice, runActivity } from './runs/activity'
import { isBlockedShellShortcut } from './shell-shortcuts'
import { migrateLegacyUserData } from './user-data'

// A quit warning is a one-way decision: only "Quit anyway" bypasses it for the
// rest of this process. Closing the window is not quitting (see
// window-all-closed below) and never touches this state or the run registry.
let quitOverride = false
let warningPending = false

// Isolated userData for the Electron smoke run and manual debugging. Production
// launches never set it, so the normal Electron path stays untouched.
const userDataOverride = process.env['SEMA_USER_DATA']
if (userDataOverride) {
  app.setPath('userData', userDataOverride)
} else {
  // Electron names userData after the app; older builds used the package name
  // (`@sema/app`), so fold that folder into the productName path first.
  migrateLegacyUserData(app.getPath('appData'), app.getPath('userData'))
}

// electron-vite sets this only in development. The packaged app gets its icon
// from the bundle (electron-builder), while the dev dock/taskbar otherwise
// keeps Electron's default mark.
const isDev = Boolean(process.env['ELECTRON_RENDERER_URL'])
const isDarwin = process.platform === 'darwin'
const devIconPath = isDev ? join(__dirname, '../../build/icon.png') : null
const devWindowIconPath = process.platform === 'darwin' ? null : devIconPath

function applyDevDockIcon(): void {
  if (process.platform !== 'darwin' || devIconPath === null) return
  const icon = nativeImage.createFromPath(devIconPath)
  if (!icon.isEmpty()) app.dock?.setIcon(icon)
}

/**
 * Replaces Electron's default application menu before the first window, so
 * its View menu (reload, devtools, zoom, fullscreen) never exists. Only the
 * roles Sema actually uses remain: on macOS the app menu (hide/quit) and the
 * Window menu, plus the Edit roles native text editing and the clipboard
 * need in inputs on every platform. The menu stays installed on
 * Windows/Linux for its accelerators; the window hides the menu bar itself.
 */
function installApplicationMenu(): void {
  const template: MenuItemConstructorOptions[] = []

  if (isDarwin) {
    template.push({
      label: app.name,
      submenu: [
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' }
      ]
    })
  }

  template.push({
    label: 'Edit',
    submenu: [
      { role: 'undo' },
      { role: 'redo' },
      { type: 'separator' },
      { role: 'cut' },
      { role: 'copy' },
      { role: 'paste' },
      { type: 'separator' },
      { role: 'selectAll' }
    ]
  })

  if (isDarwin) {
    template.push({
      label: 'Window',
      submenu: [{ role: 'minimize' }, { role: 'close' }]
    })
  }

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

/**
 * Locks a window's contents to the app document and swallows shell commands
 * Sema does not define. Blocked chords never reach the renderer or a menu
 * accelerator (`before-input-event`), new-window requests are denied,
 * navigation away from the loaded app URL is prevented (programmatic loads
 * and same-URL reloads such as dev HMR do not trip this), and Windows/Linux
 * browser app-commands (mouse back/forward and kin) are ignored. The chord
 * policy lives in `shell-shortcuts.ts` and applies in every environment.
 */
function installShellGuards(win: BrowserWindow): void {
  const contents = win.webContents

  contents.on('before-input-event', (event, input) => {
    if (isBlockedShellShortcut(input, process.platform)) event.preventDefault()
  })

  contents.setWindowOpenHandler(() => ({ action: 'deny' }))

  contents.on('will-navigate', (event, url) => {
    if (url !== contents.getURL()) event.preventDefault()
  })

  // `app-command` is a window event, not a webContents one. It only fires on
  // Windows/Linux, for mouse back/forward buttons and similar browser keys.
  win.on('app-command', (event, command) => {
    if (command.startsWith('browser-')) event.preventDefault()
  })
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    // Rail collapses to 64px below 900; 720 keeps the studio usable at 800.
    minWidth: 720,
    minHeight: 620,
    title: 'Sema',
    // The resolved desk token (ADR-0008): main applies the stored Appearance
    // before the first window, so a forced Night on a light OS never flashes.
    backgroundColor: currentChrome().backgroundColor,
    // Native traffic lights stay; the renderer paints the Paper drag strip.
    ...(process.platform === 'darwin'
      ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 14, y: 13 } }
      : {}),
    ...(devWindowIconPath ? { icon: devWindowIconPath } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: false
    }
  })

  installShellGuards(win)
  // No `autoHideMenuBar`: that would let Alt revive the bar. The installed
  // menu stays for its accelerators; non-macOS windows never show it.
  if (!isDarwin) win.setMenuBarVisibility(false)

  if (process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

void app.whenReady().then(async () => {
  // Rename stored goal-level `refinement` versions before any pass that
  // validates them with the current mode enum. The read path also normalizes
  // in memory, so a failed pass never locks the learner out of a document.
  try {
    const migrated = await migrateImprovementModes(join(app.getPath('userData'), 'profiles'))
    if (migrated.rewritten > 0) {
      console.info(`[sema] renamed improvement modes in ${migrated.rewritten} document(s)`)
    }
  } catch (error) {
    console.warn('[sema] improvement-mode migration failed', error)
  }

  // The editor no longer has an inline hard-break node, so normalize every
  // stored working draft before the first window can open one.
  try {
    const migrated = await migrateWorkingDraftHardBreaks(join(app.getPath('userData'), 'profiles'))
    if (migrated.rewritten > 0) {
      console.info(`[sema] normalized hard breaks in ${migrated.rewritten} working draft(s)`)
    }
  } catch (error) {
    // A migration problem must not keep the learner out of the app; the next
    // save still normalizes the open document.
    console.warn('[sema] working-draft migration failed', error)
  }

  applyDevDockIcon()
  installApplicationMenu()

  const profileStore = createProfileStore(
    join(app.getPath('userData'), 'profiles'),
    join(app.getPath('userData'), 'profiles.json')
  )
  registerIpc(profileStore)
  // Native chrome follows the stored Appearance from the first frame.
  const appearance = await profileStore.getAppearance().catch((error: unknown) => {
    console.warn('[sema] appearance read failed, following the system scheme', error)
    return DEFAULT_APPEARANCE
  })
  applyAppearance(appearance)
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('before-quit', (event) => {
  const decision = decideQuit({
    activeCount: runActivity.count(),
    override: quitOverride,
    warningPending
  })
  if (decision === 'allow') return

  event.preventDefault()
  if (decision === 'prevent') return

  warningPending = true
  void dialog
    .showMessageBox({
      type: 'warning',
      buttons: ['Return to Sema', 'Quit anyway'],
      defaultId: 0,
      cancelId: 0,
      message: 'Model calls are still running',
      detail:
        'Sema is still working on model requests. If you quit now, unfinished results will be lost. You can return to Sema and wait, or quit anyway.'
    })
    .then(({ response }) => {
      warningPending = false
      if (quitChoice(response) === 'quit') {
        quitOverride = true
        runActivity.clear()
        app.quit()
      }
    })
    .catch(() => {
      // A dialog failure must not leave every later quit permanently blocked.
      warningPending = false
    })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
