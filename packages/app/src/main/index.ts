import { app, BrowserWindow, dialog, nativeImage } from 'electron'
import { join } from 'node:path'
import { DEFAULT_APPEARANCE } from '@sema/shared'
import { applyAppearance, currentChrome } from './appearance'
import { createProfileStore } from './profile/profile-store'
import { migrateImprovementModes } from './documents/migrate-improvement-modes'
import { migrateWorkingDraftHardBreaks } from './documents/migrate-working-drafts'
import { registerIpc } from './ipc'
import { decideQuit, quitChoice, runActivity } from './runs/activity'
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
const devIconPath = isDev ? join(__dirname, '../../build/icon.png') : null
const devWindowIconPath = process.platform === 'darwin' ? null : devIconPath

function applyDevDockIcon(): void {
  if (process.platform !== 'darwin' || devIconPath === null) return
  const icon = nativeImage.createFromPath(devIconPath)
  if (!icon.isEmpty()) app.dock?.setIcon(icon)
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
