const { app, BrowserWindow, globalShortcut, ipcMain, clipboard, nativeImage, screen, dialog, desktopCapturer } = require('electron');
const path = require('path');
const fs = require('fs');

// PERFORMANCE: Disable hardware acceleration for cleaner captures
app.disableHardwareAcceleration();

let mainWindow;

function createWindow() {
  const primaryDisplay = screen.getPrimaryDisplay();
  const { width, height } = primaryDisplay.bounds;

  mainWindow = new BrowserWindow({
    width: width,
    height: height,
	icon: path.join(__dirname, 'icon.png'), //
    x: 0,
    y: 0,
    frame: false,
    transparent: true,
    fullscreen: false, 
    alwaysOnTop: true,
    enableLargerThanScreen: true,
    skipTaskbar: true,
    hasShadow: false,
    show: false, 
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
      backgroundThrottling: false
    }
  });

  mainWindow.setAlwaysOnTop(true, "screen-saver");
  mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  mainWindow.loadFile('index.html');
}

/**
 * NEW CAPTURE LOGIC (MAIN PROCESS)
 * 1. Hide Window
 * 2. Identify Screen
 * 3. Capture Screen
 * 4. Send Image to Renderer
 */
async function captureAndFreeze() {
  // 1. Hide window so we don't screenshot ourselves
  mainWindow.hide();

  // 2. Identify where the mouse is
  const point = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(point);
  
  // Move window to that screen immediately (invisible)
  mainWindow.setBounds(display.bounds);

  try {
    // 3. Capture all screens
    const inputSources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { 
        width: display.size.width * display.scaleFactor, 
        height: display.size.height * display.scaleFactor 
      }
    });

    // Find the source that matches our active display
    // Note: display.id is a number, source.display_id is a string. 
    const source = inputSources.find(s => s.display_id == display.id) || inputSources[0];

    // 4. Send the image data to the renderer
    // We send it as a base64 Data URL
    mainWindow.webContents.send('load-screenshot', source.thumbnail.toDataURL());

  } catch (e) {
    console.error("Main Process Capture Failed:", e);
    mainWindow.show(); // Show anyway so user isn't stuck
  }
}

function registerGlobalShortcut(accelerator) {
  globalShortcut.unregisterAll();
  try {
    globalShortcut.register(accelerator, () => {
      captureAndFreeze();
    });
    return true;
  } catch (err) {
    console.error("Hotkey registration failed:", err);
    return false;
  }
}

app.whenReady().then(() => {
  createWindow();
  registerGlobalShortcut('CommandOrControl+1');
});

// --- IPC HANDLERS ---

// Renderer calls this when it has finished painting the background
ipcMain.on('show-overlay', () => {
    mainWindow.show();
    mainWindow.focus();
});

ipcMain.on('close-overlay', () => {
  mainWindow.hide();
  if (process.platform === 'darwin') app.hide(); 
  mainWindow.webContents.send('reset-canvas');
});

ipcMain.on('update-hotkey', (event, newKey) => {
  const success = registerGlobalShortcut(newKey);
  event.reply('hotkey-updated', success);
});

// "Trash" button calls this to refresh the screen
ipcMain.on('hide-for-capture', () => {
    captureAndFreeze();
});

ipcMain.handle('select-directory', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory']
  });
  return result.filePaths[0];
});

ipcMain.on('save-screenshot', async (event, { dataURL, savePath }) => {
  try {
    const image = nativeImage.createFromDataURL(dataURL);
    clipboard.writeImage(image);
    
    const targetFolder = savePath || app.getPath('downloads');
    const filename = `Pointr_${Date.now()}.png`;
    const fullPath = path.join(targetFolder, filename);
    
    fs.writeFile(fullPath, image.toPNG(), (err) => {
      if (err) console.error("Failed to save:", err);
    });
  } catch (e) {
    console.error("Save failed", e);
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});