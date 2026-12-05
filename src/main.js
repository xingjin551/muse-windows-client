'use strict';

const path = require('node:path');
const fs = require('node:fs');
const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  Notification,
  dialog,
  globalShortcut,
  nativeImage,
  session,
  shell,
} = require('electron');

const policy = require('./policy');
const { Store } = require('./store');

const APP_NAME = 'Muse Windows';
const HOTKEY = 'Control+Alt+M';

let store;
let tray = null;
let mainWindow = null;
let isQuitting = false;
const childWindows = new Set();
const appWindows = new Set();
const configuredPartitions = new Set();
const downloads = []; // { filename, savePath, state, received, total, startedAt }

function iconPath() {
  return path.join(__dirname, '..', 'assets', 'icon.png');
}

function uniqueSavePath(dir, filename) {
  const safeName = path.basename(String(filename || 'download')).replace(/[<>:"/\\|?*]/g, '_');
  const ext = path.extname(safeName);
  const stem = ext ? safeName.slice(0, -ext.length) : safeName;
  let candidate = path.join(dir, safeName);
  let counter = 1;
  while (fs.existsSync(candidate)) {
    candidate = path.join(dir, `${stem} (${counter})${ext}`);
    counter += 1;
  }
  return candidate;
}

function openExternalIfSafe(url) {
  if (policy.isSafeExternal(url)) {
    shell.openExternal(url).catch(() => {});
  }
}

function configureSession(partition) {
  const ses = session.fromPartition(partition);
  if (configuredPartitions.has(partition)) return ses;
  configuredPartitions.add(partition);

  ses.setPermissionRequestHandler((webContents, permission, callback) => {
    const url = webContents.getURL();
    callback(policy.isPermissionAllowed(permission, url));
  });
  ses.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => {
    return policy.isPermissionAllowed(permission, requestingOrigin);
  });

  ses.on('will-download', (_event, item) => {
    const dir = app.getPath('downloads');
    const savePath = uniqueSavePath(dir, item.getFilename());
    item.setSavePath(savePath);

    const record = {
      filename: path.basename(savePath),
      savePath,
      state: 'progressing',
      received: 0,
      total: item.getTotalBytes(),
      startedAt: Date.now(),
    };
    downloads.unshift(record);
    if (downloads.length > 50) downloads.length = 50;

    item.on('updated', () => {
      record.received = item.getReceivedBytes();
      record.total = item.getTotalBytes();
      if (mainWindow && !mainWindow.isDestroyed() && record.total > 0) {
        mainWindow.setProgressBar(record.received / record.total);
      }
      updateTrayMenu();
    });

    item.once('done', (_doneEvent, state) => {
      record.state = state;
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.setProgressBar(-1);
      }
      if (state === 'completed' && Notification.isSupported()) {
        const notice = new Notification({
          title: '下载完成',
          body: record.filename,
        });
        notice.on('click', () => shell.showItemInFolder(savePath));
        notice.show();
      }
      updateTrayMenu();
    });
  });

  return ses;
}

function hardenWebContents(webContents, { isPopup = false } = {}) {
  webContents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });

  webContents.on('will-navigate', (event, url) => {
    if (isPopup) {
      if (!policy.isAllowedPopup(url)) {
        event.preventDefault();
        openExternalIfSafe(url);
      }
      return;
    }
    if (!policy.isAllowedMainNavigation(url)) {
      event.preventDefault();
      openExternalIfSafe(url);
    }
  });

  webContents.setWindowOpenHandler(({ url }) => {
    if (policy.isAllowedPopup(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520,
          height: 720,
          autoHideMenuBar: true,
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            webviewTag: false,
          },
        },
      };
    }
    openExternalIfSafe(url);
    return { action: 'deny' };
  });

  webContents.on('did-create-window', (child) => {
    childWindows.add(child);
    hardenWebContents(child.webContents, { isPopup: true });
    child.on('closed', () => childWindows.delete(child));
  });

  // Certificate problems are never bypassed.
  webContents.on('certificate-error', (event, _url, _error, _cert, callback) => {
    event.preventDefault();
    callback(false);
  });
}

function createMainWindow(profile) {
  const partition = store.partitionFor(profile.id);
  configureSession(partition);

  const bounds = store.data.windowBounds || {};
  const win = new BrowserWindow({
    width: bounds.width || 1240,
    height: bounds.height || 820,
    x: bounds.x,
    y: bounds.y,
    minWidth: 820,
    minHeight: 600,
    show: false,
    icon: iconPath(),
    title: APP_NAME,
    webPreferences: {
      partition,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
      spellcheck: true,
      backgroundThrottling: false,
    },
  });

  hardenWebContents(win.webContents);
  appWindows.add(win);
  win.webContents.setZoomFactor(store.getZoom(profile.id));

  win.once('ready-to-show', () => {
    if (!app.commandLine.hasSwitch('hidden')) win.show();
  });

  win.on('page-title-updated', (_event, title) => {
    const match = /^\((\d+)\)/.exec(title || '');
    const unread = match ? match[1] : null;
    win.setTitle(unread ? `(${unread}) ${APP_NAME} — ${profile.name}` : `${APP_NAME} — ${profile.name}`);
    if (tray) {
      tray.setToolTip(unread ? `${APP_NAME}（${unread} 条未读）` : APP_NAME);
    }
  });

  let boundsTimer = null;
  const saveBounds = () => {
    if (win.isDestroyed() || win.isMinimized() || win.isMaximized()) return;
    clearTimeout(boundsTimer);
    boundsTimer = setTimeout(() => store.setWindowBounds(win.getNormalBounds()), 400);
  };
  win.on('resize', saveBounds);
  win.on('move', saveBounds);

  win.on('close', (event) => {
    if (!isQuitting && store.data.closeToTray && tray) {
      event.preventDefault();
      win.hide();
    }
  });

  win.on('closed', () => {
    appWindows.delete(win);
    if (mainWindow === win) {
      mainWindow = [...appWindows].at(-1) || null;
    }
  });

  win.loadURL(policy.MUSE_HOME);
  return win;
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    mainWindow = [...appWindows].find((win) => !win.isDestroyed()) || createMainWindow(store.activeProfile);
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function toggleMainWindow() {
  if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && mainWindow.isFocused()) {
    mainWindow.hide();
  } else {
    showMainWindow();
  }
}

function switchProfile(profileId) {
  if (!store.setActiveProfile(profileId)) return;
  const old = mainWindow;
  mainWindow = createMainWindow(store.activeProfile);
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.focus();
    if (old && !old.isDestroyed()) old.destroy();
  });
  buildMenu();
  updateTrayMenu();
}

async function clearProfileData(profile) {
  const { response } = await dialog.showMessageBox(mainWindow, {
    type: 'warning',
    buttons: ['取消', '清除并退出登录'],
    defaultId: 0,
    cancelId: 0,
    title: '清除账号数据',
    message: `要清除「${profile.name}」的本地登录数据吗？`,
    detail: '这会删除该配置在本机保存的 Cookie 和缓存，并退出登录。云端对话和任务不受影响。',
  });
  if (response !== 1) return;
  const ses = session.fromPartition(store.partitionFor(profile.id));
  await ses.clearStorageData();
  await ses.clearCache();
  if (profile.id === store.activeProfile.id && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.loadURL(policy.MUSE_HOME);
  }
}

async function deleteProfile(profile) {
  const { response } = await dialog.showMessageBox(mainWindow, {
    type: 'warning',
    buttons: ['取消', '删除配置'],
    defaultId: 0,
    cancelId: 0,
    title: '删除账号配置',
    message: `要删除「${profile.name}」吗？`,
    detail: '该配置的本地登录数据会被清除。云端对话和任务不受影响。',
  });
  if (response !== 1) return;
  const ses = session.fromPartition(store.partitionFor(profile.id));
  await ses.clearStorageData();
  await ses.clearCache();
  const wasActive = profile.id === store.activeProfile.id;
  if (store.removeProfile(profile.id) && wasActive) {
    switchProfile(store.activeProfile.id);
  } else {
    buildMenu();
    updateTrayMenu();
  }
}

function setZoom(factor) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const clamped = Math.min(2.5, Math.max(0.5, factor));
  mainWindow.webContents.setZoomFactor(clamped);
  store.setZoom(store.activeProfile.id, clamped);
}

function applyOpenAtLogin() {
  if (process.platform === 'win32') {
    app.setLoginItemSettings({
      openAtLogin: Boolean(store.data.openAtLogin),
      args: ['--hidden'],
    });
  }
}

function profileMenuItems() {
  return store.profiles.map((profile) => ({
    label: profile.name,
    type: 'radio',
    checked: profile.id === store.activeProfile.id,
    click: () => switchProfile(profile.id),
  }));
}

function buildMenu() {
  const template = [
    {
      label: '文件',
      submenu: [
        { label: '新建窗口', accelerator: 'CmdOrCtrl+N', click: () => { mainWindow = createMainWindow(store.activeProfile); showMainWindow(); } },
        { label: '在浏览器中打开 Muse', click: () => shell.openExternal(policy.MUSE_HOME) },
        { type: 'separator' },
        { label: '打开下载文件夹', click: () => shell.openPath(app.getPath('downloads')) },
        { label: '打开数据文件夹', click: () => shell.openPath(app.getPath('userData')) },
        { type: 'separator' },
        { label: '退出', accelerator: 'CmdOrCtrl+Q', click: () => { isQuitting = true; app.quit(); } },
      ],
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' },
      ],
    },
    {
      label: '查看',
      submenu: [
        { label: '后退', accelerator: 'Alt+Left', click: () => mainWindow?.webContents.navigationHistory.goBack() },
        { label: '前进', accelerator: 'Alt+Right', click: () => mainWindow?.webContents.navigationHistory.goForward() },
        { label: '刷新', accelerator: 'CmdOrCtrl+R', click: () => mainWindow?.webContents.reload() },
        { label: '回到 Muse 首页', accelerator: 'Alt+Home', click: () => mainWindow?.loadURL(policy.MUSE_HOME) },
        { type: 'separator' },
        { label: '放大', accelerator: 'CmdOrCtrl+=', click: () => setZoom(store.getZoom(store.activeProfile.id) + 0.1) },
        { label: '缩小', accelerator: 'CmdOrCtrl+-', click: () => setZoom(store.getZoom(store.activeProfile.id) - 0.1) },
        { label: '重置缩放', accelerator: 'CmdOrCtrl+0', click: () => setZoom(1) },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '全屏' },
      ],
    },
    {
      label: '账号',
      submenu: [
        ...profileMenuItems(),
        { type: 'separator' },
        {
          label: '添加账号配置',
          click: () => {
            const profile = store.addProfile();
            switchProfile(profile.id);
          },
        },
        {
          label: '清除当前账号登录数据…',
          click: () => clearProfileData(store.activeProfile),
        },
        {
          label: '删除当前账号配置…',
          enabled: store.profiles.length > 1,
          click: () => deleteProfile(store.activeProfile),
        },
      ],
    },
    {
      label: '设置',
      submenu: [
        {
          label: '关闭窗口时最小化到托盘',
          type: 'checkbox',
          checked: Boolean(store.data.closeToTray),
          click: (item) => { store.data.closeToTray = item.checked; store.save(); },
        },
        {
          label: '开机自动启动（隐藏到托盘）',
          type: 'checkbox',
          checked: Boolean(store.data.openAtLogin),
          click: (item) => { store.data.openAtLogin = item.checked; store.save(); applyOpenAtLogin(); },
        },
      ],
    },
    {
      label: '帮助',
      submenu: [
        {
          label: '关于',
          click: () => dialog.showMessageBox(mainWindow, {
            type: 'info',
            title: '关于 Muse Windows',
            message: `Muse Windows v${app.getVersion()}`,
            detail: [
              '非官方开源桌面外壳：只在独立窗口中显示 muse.ai，登录始终在 Meta 官方页面完成。',
              '本应用不收集密码、不做自动批准、不包含遥测。',
              `数据文件夹：${app.getPath('userData')}`,
              `下载文件夹：${app.getPath('downloads')}`,
              `全局热键：Ctrl+Alt+M 显示/隐藏窗口。`,
            ].join('\n'),
          }),
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function updateTrayMenu() {
  if (!tray) return;
  const recent = downloads.slice(0, 5);
  const template = [
    { label: '打开 Muse', click: showMainWindow },
    { label: '新建窗口', click: () => { mainWindow = createMainWindow(store.activeProfile); showMainWindow(); } },
    { type: 'separator' },
    { label: '账号', submenu: profileMenuItems() },
    { type: 'separator' },
    {
      label: recent.length ? '最近下载' : '最近下载（暂无）',
      enabled: recent.length > 0,
      submenu: recent.map((record) => ({
        label: record.state === 'completed' ? record.filename : `${record.filename}（${record.state}）`,
        click: () => shell.showItemInFolder(record.savePath),
      })),
    },
    { label: '打开下载文件夹', click: () => shell.openPath(app.getPath('downloads')) },
    { type: 'separator' },
    { label: '退出', click: () => { isQuitting = true; app.quit(); } },
  ];
  tray.setContextMenu(Menu.buildFromTemplate(template));
}

function createTray() {
  const image = nativeImage.createFromPath(iconPath());
  tray = new Tray(image.isEmpty() ? nativeImage.createEmpty() : image.resize({ width: 16, height: 16 }));
  tray.setToolTip(APP_NAME);
  tray.on('click', toggleMainWindow);
  tray.on('double-click', showMainWindow);
  updateTrayMenu();
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', showMainWindow);

  app.whenReady().then(() => {
    store = new Store(path.join(app.getPath('userData'), 'settings.json'));
    applyOpenAtLogin();
    buildMenu();
    createTray();
    mainWindow = createMainWindow(store.activeProfile);

    const registered = globalShortcut.register(HOTKEY, toggleMainWindow);
    if (!registered) {
      console.warn(`Global shortcut ${HOTKEY} could not be registered (already in use?).`);
    }

    app.on('activate', showMainWindow);
  });

  app.on('window-all-closed', () => {
    // Keep running in the tray on Windows; quit only via menu/tray.
    if (process.platform !== 'win32') app.quit();
  });

  app.on('before-quit', () => {
    isQuitting = true;
    globalShortcut.unregisterAll();
  });
}
