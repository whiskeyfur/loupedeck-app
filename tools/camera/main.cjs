// Camera helper: a small window with the webcam's live picture and a Capture
// button. Each capture is saved to ~/.cache/loupedeck-camera/ as
// capture-<time>.jpg and latest.jpg, for Claude (or anyone) to look at.
//   npm run camera
const { app, BrowserWindow, ipcMain, session } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')

const OUT = path.join(os.homedir(), '.cache', 'loupedeck-camera')
app.setName('loupedeck-camera')

app.whenReady().then(() => {
    fs.mkdirSync(OUT, { recursive: true })
    // Let the page use the camera without asking
    // (including the camera's own zoom, pan and tilt)
    const camera = p => p === 'media' || /pan|tilt|zoom|camera/i.test(p)
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(camera(permission)))
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => camera(permission))
    const win = new BrowserWindow({
        width: 980, height: 700, title: 'Camera: capture a frame', backgroundColor: '#0d1014', autoHideMenuBar: true,
        webPreferences: { preload: path.join(__dirname, 'preload.cjs') },
    })
    win.loadFile(path.join(__dirname, 'index.html'))
})

// Save a captured frame (a JPEG data URL); returns where it went
ipcMain.handle('capture', (_e, dataUrl) => {
    const buf = Buffer.from(String(dataUrl).replace(/^data:image\/\w+;base64,/, ''), 'base64')
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const file = path.join(OUT, `capture-${stamp}.jpg`)
    fs.writeFileSync(file, buf)
    fs.writeFileSync(path.join(OUT, 'latest.jpg'), buf)
    return file
})
// Focus straight through V4L2 (v4l2.py): Chromium's focus mode doesn't
// reliably stop the C920 from autofocusing. Tries each /dev/video* until one
// takes the control.
const { execFile } = require('node:child_process')
ipcMain.handle('v4l2', async (_e, name, value) => {
    for (const dev of fs.readdirSync('/dev').filter(d => /^video\d+$/.test(d)).map(d => `/dev/${d}`)) {
        const arg = value == null ? [] : value === 'range' ? ['range'] : [String(Math.round(value))]
        const out = await new Promise(res => execFile('python3', [path.join(__dirname, 'v4l2.py'), dev, name, ...arg], { timeout: 2000 }, (err, stdout) => res(err ? null : stdout.trim())))
        if (out != null) return value === 'range' ? out.split(' ').map(Number) : Number(out)
    }
    return null
})
app.on('window-all-closed', () => app.quit())
