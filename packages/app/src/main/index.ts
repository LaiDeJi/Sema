import { app, BrowserWindow } from 'electron'
import { join } from 'node:path'
import { registerIpc } from './ipc'
import { migrateLegacyUserData } from './user-data'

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

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    // Rail collapses to 64px below 900; 720 keeps the studio usable at 800.
    minWidth: 720,
    minHeight: 620,
    title: 'Sema',
    backgroundColor: '#F7F9F4',
    // Native traffic lights stay; the renderer paints the Paper drag strip.
    ...(process.platform === 'darwin'
      ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 14, y: 13 } }
      : {}),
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

void app.whenReady().then(() => {
  registerIpc()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
