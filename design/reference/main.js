const { app, BrowserWindow, ipcMain, dialog, Menu, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { Client } = require('ssh2');
const https = require('https');
const http = require('http');
const netModule = require('net');
const { spawn, exec } = require('child_process');

const APP_VERSION = require('./package.json').version;

let mainWindow;
let splashWindow;
const sshConnections = {};    // id -> { client, shell, config }
const telnetConnections = {}; // id -> { socket, config }
const localShells = {};       // id -> { process, type, config }
const connSenders = {};       // id -> webContents (tracks which window owns each connection)

function safeSend(id, channel, ...args) {
  const wc = connSenders[id];
  if (wc && !wc.isDestroyed()) { wc.send(channel, ...args); return; }
  // Fallback to mainWindow
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, ...args);
}

// ── Config ──────────────────────────────────────────────────────────────────

const CONFIG_DIR = path.join(app.getPath('userData'));
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');

function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_FILE)) return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8'));
  } catch (e) {}
  return { connections: [], groups: [], settings: { aiEndpoint: 'https://api.deepseek.com/v1/chat/completions', aiModel: 'deepseek-chat', aiKey: '' } };
}

function saveConfig(config) {
  if (!fs.existsSync(CONFIG_DIR)) fs.mkdirSync(CONFIG_DIR, { recursive: true });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2), 'utf-8');
}

function loadConnections() { return loadConfig().connections || []; }
function saveConnections(list) { const c = loadConfig(); c.connections = list; saveConfig(c); }
function loadGroups() { return loadConfig().groups || []; }
function saveGroups(groups) { const c = loadConfig(); c.groups = groups; saveConfig(c); }
function loadSettings() { return loadConfig().settings || {}; }
function saveSettings(settings) { const c = loadConfig(); c.settings = { ...c.settings, ...settings }; saveConfig(c); }

const SNAPSHOTS_FILE = path.join(CONFIG_DIR, 'snapshots.json');
function loadSnapshots() { try { if (fs.existsSync(SNAPSHOTS_FILE)) return JSON.parse(fs.readFileSync(SNAPSHOTS_FILE, 'utf-8')); } catch(e) {} return []; }
function saveSnapshots(list) { if (!fs.existsSync(CONFIG_DIR)) fs.mkdirSync(CONFIG_DIR, { recursive: true }); fs.writeFileSync(SNAPSHOTS_FILE, JSON.stringify(list), 'utf-8'); }

// ── Window ──────────────────────────────────────────────────────────────────

function createSplash() {
  const iconPath = path.join(__dirname, 'assets', 'icon.ico');
  splashWindow = new BrowserWindow({
    width: 420, height: 320,
    frame: false, transparent: true, resizable: false,
    alwaysOnTop: true, center: true,
    skipTaskbar: true,
    ...(fs.existsSync(iconPath) ? { icon: iconPath } : {}),
    webPreferences: { contextIsolation: true, nodeIntegration: false }
  });
  splashWindow.loadFile('splash.html');
  splashWindow.webContents.on('did-finish-load', () => {
    splashWindow.webContents.executeJavaScript(`document.querySelector('.version').textContent = 'v${APP_VERSION}'`);
  });
}

function createWindow() {
  const iconPath = path.join(__dirname, 'assets', 'icon.ico');
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    frame: false,
    show: false,
    backgroundColor: '#11111b',
    ...(fs.existsSync(iconPath) ? { icon: iconPath } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    }
  });

  mainWindow.loadFile('index.html');
  Menu.setApplicationMenu(null);

  // Open links in system default browser, not in-app
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file://')) { e.preventDefault(); shell.openExternal(url); }
  });

  mainWindow.once('ready-to-show', () => {
    setTimeout(() => {
      mainWindow.show();
      if (splashWindow && !splashWindow.isDestroyed()) splashWindow.destroy();
      splashWindow = null;
    }, 1800);
  });

  mainWindow.on('maximize', () => mainWindow.webContents.send('window-state', true));
  mainWindow.on('unmaximize', () => mainWindow.webContents.send('window-state', false));

  // On close: check desktop shortcut
  mainWindow.on('close', async (e) => {
    const config = loadConfig();
    if (config.neverAskShortcut) return;

    const shortcutPath = path.join(app.getPath('desktop'), 'NewCloud Terminal.lnk');
    if (fs.existsSync(shortcutPath)) return;

    e.preventDefault();
    const result = await dialog.showMessageBox(mainWindow, {
      type: 'question',
      title: '创建桌面快捷方式',
      message: '是否在桌面创建 NewCloud Terminal 快捷方式？',
      buttons: ['创建', '否', '以后不再询问'],
      defaultId: 0,
      cancelId: 1,
      noLink: true
    });

    if (result.response === 0) {
      try {
        const exePath = process.execPath;
        const iconDest = path.join(app.getPath('userData'), 'icon.ico');
        const iconSrc = path.join(__dirname, 'assets', 'icon.ico');
        try { fs.copyFileSync(iconSrc, iconDest); } catch (e) {}
        const iconPath = fs.existsSync(iconDest) ? iconDest : exePath;
        shell.writeShortcutLink(shortcutPath, 'create', {
          target: exePath,
          cwd: path.dirname(exePath),
          icon: iconPath,
          iconIndex: 0,
          description: 'NewCloud Terminal - AI 驱动的智能远程连接管理工具'
        });
      } catch (err) {
        console.error('Failed to create shortcut:', err);
      }
    } else if (result.response === 2) {
      config.neverAskShortcut = true;
      saveConfig(config);
    }

    mainWindow.destroy();
  });
}

app.whenReady().then(() => { createSplash(); createWindow(); });
app.on('window-all-closed', () => {
  Object.keys(sshConnections).forEach(id => disconnectSSH(id));
  Object.keys(telnetConnections).forEach(id => disconnectTelnet(id));
  Object.keys(localShells).forEach(id => disconnectLocal(id));
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.handle('open-external', (_, url) => shell.openExternal(url));
ipcMain.handle('get-version', () => APP_VERSION);

// ── Window Controls ─────────────────────────────────────────────────────────

ipcMain.handle('win-minimize', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win) win.minimize();
});
ipcMain.handle('win-maximize', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win) win.isMaximized() ? win.unmaximize() : win.maximize();
});
ipcMain.handle('win-close', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win) win.close();
});

ipcMain.handle('new-window', () => {
  const iconPath = path.join(__dirname, 'assets', 'icon.ico');
  const win = new BrowserWindow({
    width: 1200, height: 800, minWidth: 900, minHeight: 600,
    frame: false, backgroundColor: '#11111b',
    ...(fs.existsSync(iconPath) ? { icon: iconPath } : {}),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  win.loadFile('index.html');
  Menu.setApplicationMenu(null);
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.on('maximize', () => win.webContents.send('window-state', true));
  win.on('unmaximize', () => win.webContents.send('window-state', false));
  return true;
});

// ── Connection CRUD ─────────────────────────────────────────────────────────

ipcMain.handle('get-connections', () => loadConnections());

ipcMain.handle('save-connection', (_, conn) => {
  const list = loadConnections();
  const idx = list.findIndex(c => c.id === conn.id);
  if (idx >= 0) {
    list[idx] = conn;
  } else {
    conn.id = conn.id || Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    list.push(conn);
  }
  saveConnections(list);
  return conn;
});

ipcMain.handle('test-connection', (_, config) => {
  const start = Date.now();
  const type = config.type || 'ssh';
  return new Promise((resolve) => {
    const timeout = setTimeout(() => resolve({ success: false, error: '连接超时' }), 10000);
    if (type === 'ssh') {
      const client = new Client();
      const opts = { host: config.host, port: parseInt(config.port) || 22, username: config.username || 'root', readyTimeout: 8000 };
      if (config.authType === 'key' && config.privateKey) {
        try { opts.privateKey = fs.readFileSync(config.privateKey, 'utf-8'); if (config.passphrase) opts.passphrase = config.passphrase; }
        catch (e) { clearTimeout(timeout); resolve({ success: false, error: '无法读取私钥: ' + e.message }); return; }
      } else { opts.password = config.password; }
      client.on('ready', () => { clearTimeout(timeout); client.end(); resolve({ success: true, time: Date.now() - start }); });
      client.on('error', (err) => { clearTimeout(timeout); resolve({ success: false, error: err.message }); });
      client.connect(opts);
    } else if (type === 'telnet') {
      const sock = new netModule.Socket();
      sock.connect(parseInt(config.port) || 23, config.host, () => { clearTimeout(timeout); sock.destroy(); resolve({ success: true, time: Date.now() - start }); });
      sock.on('error', (err) => { clearTimeout(timeout); resolve({ success: false, error: err.message }); });
    } else {
      clearTimeout(timeout);
      resolve({ success: true, time: 0 });
    }
  });
});

ipcMain.handle('delete-connection', (_, id) => {
  disconnectSSH(id);
  disconnectTelnet(id);
  disconnectLocal(id);
  const list = loadConnections().filter(c => c.id !== id);
  saveConnections(list);
  return true;
});

// ── SSH Connect / Disconnect ────────────────────────────────────────────────

ipcMain.handle('ssh-connect', (event, connConfig) => {
  connSenders[connConfig.id] = event.sender;
  return new Promise((resolve) => {
    const id = connConfig.id;

    if (sshConnections[id]?.client) {
      resolve({ success: true, id });
      return;
    }

    function buildConnOpts(cfg) {
      const opts = {
        host: cfg.host,
        port: parseInt(cfg.port) || 22,
        username: cfg.username,
        readyTimeout: 10000,
        keepaliveInterval: 15000,
      };
      if (cfg.authType === 'key') {
        try {
          opts.privateKey = fs.readFileSync(cfg.privateKey, 'utf-8');
          if (cfg.passphrase) opts.passphrase = cfg.passphrase;
        } catch (e) {
          return { error: '无法读取私钥文件: ' + e.message };
        }
      } else {
        opts.password = cfg.password;
      }
      return opts;
    }

    function setupShell(client) {
      client.shell({ term: 'xterm-256color', cols: 120, rows: 30 }, (err, stream) => {
        if (err) { resolve({ success: false, error: 'Shell 启动失败: ' + err.message }); return; }
        sshConnections[id] = { client, shell: stream, config: connConfig, jumpClient: null, tunnelServers: [] };
        stream.on('data', (data) => { safeSend(id, 'ssh-data', id, data.toString('utf-8')); });
        stream.stderr?.on('data', (data) => { safeSend(id, 'ssh-data', id, data.toString('utf-8')); });
        stream.on('close', () => { safeSend(id, 'ssh-closed', id); delete sshConnections[id]; delete connSenders[id]; });
        // Setup tunnels
        if (connConfig.tunnels && connConfig.tunnels.length > 0) {
          setupTunnels(id, client, connConfig.tunnels);
        }
        resolve({ success: true, id });
      });
    }

    // Jump host support
    if (connConfig.jumpHost && connConfig.jumpHost.host) {
      const jump = connConfig.jumpHost;
      const jumpClient = new Client();
      const jumpOpts = buildConnOpts({ host: jump.host, port: jump.port || 22, username: jump.username, password: jump.password, authType: jump.authType, privateKey: jump.privateKey, passphrase: jump.passphrase });
      if (jumpOpts.error) { resolve({ success: false, error: '跳板机: ' + jumpOpts.error }); return; }

      jumpClient.on('ready', () => {
        jumpClient.forwardOut('127.0.0.1', 0, connConfig.host, parseInt(connConfig.port) || 22, (err, stream) => {
          if (err) { resolve({ success: false, error: '跳板机转发失败: ' + err.message }); jumpClient.end(); return; }
          const client = new Client();
          const targetOpts = buildConnOpts(connConfig);
          if (targetOpts.error) { resolve({ success: false, error: targetOpts.error }); jumpClient.end(); return; }
          targetOpts.sock = stream;
          delete targetOpts.host;
          delete targetOpts.port;
          client.on('ready', () => {
            sshConnections[id] = { ...sshConnections[id], jumpClient };
            setupShell(client);
          });
          client.on('error', (err) => { resolve({ success: false, error: err.message }); jumpClient.end(); });
          client.on('close', () => { safeSend(id, 'ssh-closed', id); jumpClient.end(); delete sshConnections[id]; delete connSenders[id]; });
          client.connect(targetOpts);
        });
      });
      jumpClient.on('error', (err) => { resolve({ success: false, error: '跳板机连接失败: ' + err.message }); });
      jumpClient.connect(jumpOpts);
    } else {
      // Direct connection
      const client = new Client();
      const connectOpts = buildConnOpts(connConfig);
      if (connectOpts.error) { resolve({ success: false, error: connectOpts.error }); return; }
      client.on('ready', () => setupShell(client));
      client.on('error', (err) => { resolve({ success: false, error: err.message }); });
      client.on('close', () => { safeSend(id, 'ssh-closed', id); delete sshConnections[id]; delete connSenders[id]; });
      client.connect(connectOpts);
    }
  });
});

ipcMain.handle('ssh-write', (_, id, data) => {
  const conn = sshConnections[id];
  if (conn?.shell?.writable) {
    conn.shell.write(data);
    return true;
  }
  return false;
});

ipcMain.handle('ssh-resize', (_, id, cols, rows) => {
  const conn = sshConnections[id];
  if (conn?.shell) {
    conn.shell.setWindow(rows, cols, 0, 0);
    return true;
  }
  return false;
});

function setupTunnels(id, client, tunnels) {
  for (const t of tunnels) {
    if (t.type === 'local') {
      const srv = netModule.createServer(sock => {
        client.forwardOut('127.0.0.1', t.localPort, t.remoteHost || '127.0.0.1', t.remotePort, (err, stream) => {
          if (err) { sock.end(); return; }
          sock.pipe(stream).pipe(sock);
        });
      });
      srv.listen(t.localPort, '127.0.0.1');
      srv.on('error', () => {});
      if (sshConnections[id]) sshConnections[id].tunnelServers.push(srv);
    } else if (t.type === 'remote') {
      client.forwardIn('0.0.0.0', t.remotePort, (err) => {
        if (err) return;
      });
      client.on('tcp connection', (info, accept) => {
        if (info.destPort === t.remotePort) {
          const ch = accept();
          const sock = new netModule.Socket();
          sock.connect(t.localPort, '127.0.0.1', () => { ch.pipe(sock).pipe(ch); });
          sock.on('error', () => ch.end());
        }
      });
    }
  }
}

// ── SOCKS Proxy ─────────────────────────────────────────────────────────────

const socksServers = {}; // id -> server

ipcMain.handle('socks-start', (_, id, port) => {
  const conn = sshConnections[id];
  if (!conn?.client) return { success: false, error: '未连接' };
  if (socksServers[id]) { try { socksServers[id].close(); } catch(e) {} }
  try {
    const srv = netModule.createServer(sock => {
      // Minimal SOCKS5 handshake
      sock.once('data', (d) => {
        if (d[0] !== 0x05) { sock.end(); return; }
        sock.write(Buffer.from([0x05, 0x00])); // No auth
        sock.once('data', (req) => {
          if (req[0] !== 0x05 || req[1] !== 0x01) { sock.end(); return; }
          let host, port;
          if (req[3] === 0x01) { host = `${req[4]}.${req[5]}.${req[6]}.${req[7]}`; port = req.readUInt16BE(8); }
          else if (req[3] === 0x03) { const len = req[4]; host = req.slice(5, 5+len).toString(); port = req.readUInt16BE(5+len); }
          else if (req[3] === 0x04) { host = Array.from(req.slice(4, 20)).map((b,i) => (i%2===0 && i>0 ? ':' : '') + b.toString(16)).join(''); port = req.readUInt16BE(20); }
          else { sock.end(); return; }
          conn.client.forwardOut('127.0.0.1', 0, host, port, (err, stream) => {
            if (err) { sock.write(Buffer.from([0x05, 0x05, 0x00, 0x01, 0,0,0,0, 0,0])); sock.end(); return; }
            const reply = Buffer.from([0x05, 0x00, 0x00, 0x01, 0,0,0,0, 0,0]);
            sock.write(reply);
            stream.pipe(sock).pipe(stream);
            stream.on('error', () => sock.end());
            sock.on('error', () => stream.end());
          });
        });
      });
    });
    srv.listen(port, '127.0.0.1');
    srv.on('error', () => {});
    socksServers[id] = srv;
    return { success: true };
  } catch (e) {
    return { success: false, error: e.message };
  }
});

ipcMain.handle('socks-stop', (_, id) => {
  if (socksServers[id]) { try { socksServers[id].close(); } catch(e) {} delete socksServers[id]; }
  return { success: true };
});

function disconnectSSH(id) {
  const conn = sshConnections[id];
  if (socksServers[id]) { try { socksServers[id].close(); } catch(e) {} delete socksServers[id]; }
  if (conn) {
    if (conn.tunnelServers) conn.tunnelServers.forEach(s => { try { s.close(); } catch(e) {} });
    try { conn.shell?.end(); } catch (e) {}
    try { conn.client?.end(); } catch (e) {}
    try { conn.jumpClient?.end(); } catch (e) {}
    delete sshConnections[id];
  }
}

ipcMain.handle('ssh-disconnect', (_, id) => {
  disconnectSSH(id);
  return true;
});

// ── Telnet Connect / Disconnect ─────────────────────────────────────────────

ipcMain.handle('telnet-connect', (event, config) => {
  return new Promise((resolve) => {
    const id = config.id;
    connSenders[id] = event.sender;
    if (telnetConnections[id]) { resolve({ success: true, id }); return; }

    const socket = new netModule.Socket();
    const host = config.host;
    const port = parseInt(config.port) || 23;
    let resolved = false;

    socket.connect(port, host, () => {
      telnetConnections[id] = { socket, config };
      resolved = true;
      resolve({ success: true, id });
    });

    socket.on('data', (data) => {
      safeSend(id, 'ssh-data', id, data.toString('utf-8'));
    });

    socket.on('error', (err) => {
      if (!resolved) { resolved = true; resolve({ success: false, error: err.message }); }
    });

    socket.on('close', () => {
      safeSend(id, 'ssh-closed', id);
      delete telnetConnections[id]; delete connSenders[id];
    });

    setTimeout(() => {
      if (!resolved) { resolved = true; socket.destroy(); resolve({ success: false, error: '连接超时' }); }
    }, 10000);
  });
});

ipcMain.handle('telnet-write', (_, id, data) => {
  const conn = telnetConnections[id];
  if (conn?.socket?.writable) { conn.socket.write(data); return true; }
  return false;
});

ipcMain.handle('telnet-disconnect', (_, id) => { disconnectTelnet(id); return true; });

function disconnectTelnet(id) {
  const conn = telnetConnections[id];
  if (conn) { try { conn.socket.destroy(); } catch (e) {} delete telnetConnections[id]; }
}

// ── Local Shell Connect / Disconnect ────────────────────────────────────────

ipcMain.handle('local-connect', (event, config) => {
  return new Promise((resolve) => {
    const id = config.id;
    connSenders[id] = event.sender;
    if (localShells[id]) { resolve({ success: true, id }); return; }

    try {
      // Try node-pty for proper PTY support
      const pty = require('node-pty');
      const shellCmd = process.platform === 'win32' ? 'powershell.exe' : 'bash';
      const ptyProc = pty.spawn(shellCmd, [], {
        name: 'xterm-256color', cols: 120, rows: 30,
        cwd: process.env.USERPROFILE || process.env.HOME || '/',
        env: process.env,
      });

      localShells[id] = { process: ptyProc, type: 'pty', config };
      ptyProc.onData((data) => { safeSend(id, 'ssh-data', id, data); });
      ptyProc.onExit(() => { safeSend(id, 'ssh-closed', id); delete localShells[id]; delete connSenders[id]; });
      resolve({ success: true, id });
    } catch (e) {
      // Fallback: child_process.spawn
      const shellCmd = process.platform === 'win32' ? 'powershell.exe' : 'bash';
      const args = process.platform === 'win32' ? ['-NoLogo', '-NoExit'] : [];
      const proc = spawn(shellCmd, args, {
        cwd: process.env.USERPROFILE || process.env.HOME || '/',
        env: { ...process.env, TERM: 'dumb' },
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      localShells[id] = { process: proc, type: 'spawn', config };
      proc.stdout.on('data', (d) => { safeSend(id, 'ssh-data', id, d.toString('utf-8')); });
      proc.stderr.on('data', (d) => { safeSend(id, 'ssh-data', id, d.toString('utf-8')); });
      proc.on('close', () => { safeSend(id, 'ssh-closed', id); delete localShells[id]; delete connSenders[id]; });
      proc.on('error', (err) => { resolve({ success: false, error: err.message }); return; });
      resolve({ success: true, id });
    }
  });
});

ipcMain.handle('local-write', (_, id, data) => {
  const shell = localShells[id];
  if (!shell) return false;
  if (shell.type === 'pty') { shell.process.write(data); }
  else { try { shell.process.stdin.write(data); } catch (e) { return false; } }
  return true;
});

ipcMain.handle('local-resize', (_, id, cols, rows) => {
  const shell = localShells[id];
  if (shell?.type === 'pty') { shell.process.resize(cols, rows); }
  return true;
});

ipcMain.handle('local-disconnect', (_, id) => { disconnectLocal(id); return true; });

function disconnectLocal(id) {
  const shell = localShells[id];
  if (shell) { try { shell.process.kill(); } catch (e) {} delete localShells[id]; }
}

// ── RDP Launch ──────────────────────────────────────────────────────────────

ipcMain.handle('rdp-launch', (_, config) => {
  if (process.platform !== 'win32') return { success: false, error: 'RDP 仅支持 Windows 系统' };

  const tmpFile = path.join(app.getPath('temp'), `nc-rdp-${config.id}.rdp`);
  const lines = [
    `full address:s:${config.host}:${config.port || 3389}`,
    config.username ? `username:s:${config.username}` : '',
    'screen mode id:i:2', 'desktopwidth:i:1920', 'desktopheight:i:1080',
    'session bpp:i:32', 'compression:i:1', 'connection type:i:7',
    'networkautodetect:i:1', 'bandwidthautodetect:i:1',
    'displayconnectionbar:i:1', 'autoreconnection enabled:i:1',
    'authentication level:i:2', 'prompt for credentials:i:1',
  ].filter(Boolean).join('\r\n');

  try {
    fs.writeFileSync(tmpFile, lines);
    exec(`mstsc "${tmpFile}"`);
    return { success: true };
  } catch (e) {
    return { success: false, error: e.message };
  }
});

// ── VNC Launch (external) ───────────────────────────────────────────────────

ipcMain.handle('vnc-launch', (_, config) => {
  const host = `${config.host}:${config.port || 5900}`;
  // Try common VNC viewers
  if (process.platform === 'win32') {
    const viewers = [
      `"C:\\Program Files\\RealVNC\\VNC Viewer\\vncviewer.exe" ${host}`,
      `"C:\\Program Files\\TightVNC\\tvnviewer.exe" ${host}`,
      `"C:\\Program Files (x86)\\TightVNC\\tvnviewer.exe" ${host}`,
    ];
    for (const cmd of viewers) {
      try { exec(cmd); return { success: true }; } catch (e) {}
    }
    return { success: false, error: '未找到 VNC 客户端，请安装 RealVNC 或 TightVNC' };
  }
  return { success: false, error: '请使用系统 VNC 客户端连接: ' + host };
});

// ── SFTP ────────────────────────────────────────────────────────────────────

function getSFTP(id) {
  return new Promise((resolve, reject) => {
    const conn = sshConnections[id];
    if (!conn?.client) {
      reject(new Error('未连接'));
      return;
    }
    conn.client.sftp((err, sftp) => {
      if (err) reject(err);
      else resolve(sftp);
    });
  });
}

ipcMain.handle('sftp-list', async (_, id, remotePath) => {
  try {
    const sftp = await getSFTP(id);
    return new Promise((resolve, reject) => {
      sftp.readdir(remotePath, (err, list) => {
        if (err) { reject(err); return; }
        const modeStr = (m) => {
          const r = (m & 4) ? 'r' : '-', w = (m & 2) ? 'w' : '-', x = (m & 1) ? 'x' : '-';
          return r + w + x;
        };
        const entries = list.map(item => {
          const m = item.attrs.mode;
          const perms = modeStr((m >> 6) & 7) + modeStr((m >> 3) & 7) + modeStr(m & 7);
          return {
            name: item.filename,
            isDirectory: item.attrs.isDirectory(),
            size: item.attrs.size,
            mtime: item.attrs.mtime * 1000,
            mode: m,
            permissions: perms,
            path: remotePath === '/' ? '/' + item.filename : remotePath + '/' + item.filename,
          };
        }).sort((a, b) => {
          if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
          return a.name.localeCompare(b.name);
        });
        resolve({ success: true, entries });
      });
    });
  } catch (e) {
    return { success: false, error: e.message };
  }
});

ipcMain.handle('sftp-download', async (_, id, remotePath, fileName) => {
  try {
    const result = await dialog.showSaveDialog(mainWindow, {
      defaultPath: fileName,
      title: '下载到本地'
    });
    if (result.canceled) return { success: false, error: 'cancelled' };

    const sftp = await getSFTP(id);
    return new Promise((resolve) => {
      sftp.fastGet(remotePath, result.filePath, (err) => {
        if (err) resolve({ success: false, error: err.message });
        else resolve({ success: true, path: result.filePath });
      });
    });
  } catch (e) {
    return { success: false, error: e.message };
  }
});

// Download to temp for drag-to-desktop
ipcMain.handle('sftp-download-temp', async (_, id, remotePath, fileName) => {
  try {
    const sftp = await getSFTP(id);
    const tmpDir = path.join(app.getPath('temp'), 'newcloud-sftp');
    if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });
    const localPath = path.join(tmpDir, fileName);
    return new Promise((resolve) => {
      sftp.fastGet(remotePath, localPath, (err) => {
        if (err) resolve({ success: false, error: err.message });
        else resolve({ success: true, path: localPath });
      });
    });
  } catch (e) {
    return { success: false, error: e.message };
  }
});

// Native drag-out from renderer (supports single file or array)
ipcMain.on('sftp-drag-start', (event, filePaths) => {
  const iconPath = path.join(__dirname, 'assets', 'icon.ico');
  const iconOpt = fs.existsSync(iconPath) ? iconPath : undefined;
  if (Array.isArray(filePaths) && filePaths.length > 1) {
    event.sender.startDrag({ files: filePaths, icon: iconOpt });
  } else {
    const f = Array.isArray(filePaths) ? filePaths[0] : filePaths;
    event.sender.startDrag({ file: f, icon: iconOpt });
  }
});

ipcMain.handle('sftp-upload', async (_, id, remotePath) => {
  try {
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openFile', 'multiSelections'],
      title: '选择要上传的文件'
    });
    if (result.canceled) return { success: false, error: 'cancelled' };

    const sftp = await getSFTP(id);
    const uploaded = [];
    for (const localPath of result.filePaths) {
      const fileName = path.basename(localPath);
      const dest = remotePath === '/' ? '/' + fileName : remotePath + '/' + fileName;
      await new Promise((resolve, reject) => {
        sftp.fastPut(localPath, dest, (err) => {
          if (err) reject(err);
          else { uploaded.push(fileName); resolve(); }
        });
      });
    }
    return { success: true, files: uploaded };
  } catch (e) {
    return { success: false, error: e.message };
  }
});

// Drag & drop upload (accepts local file paths directly)
ipcMain.handle('sftp-upload-files', async (_, id, remotePath, filePaths) => {
  try {
    const sftp = await getSFTP(id);
    const uploaded = [];
    for (const localPath of filePaths) {
      const fileName = path.basename(localPath);
      const dest = remotePath === '/' ? '/' + fileName : remotePath + '/' + fileName;
      await new Promise((resolve, reject) => {
        sftp.fastPut(localPath, dest, (err) => {
          if (err) reject(err);
          else { uploaded.push(fileName); resolve(); }
        });
      });
    }
    return { success: true, files: uploaded };
  } catch (e) {
    return { success: false, error: e.message };
  }
});

ipcMain.handle('sftp-delete', async (_, id, remotePath, isDir) => {
  try {
    const sftp = await getSFTP(id);
    return new Promise((resolve) => {
      const cb = (err) => {
        if (err) resolve({ success: false, error: err.message });
        else resolve({ success: true });
      };
      if (isDir) sftp.rmdir(remotePath, cb);
      else sftp.unlink(remotePath, cb);
    });
  } catch (e) {
    return { success: false, error: e.message };
  }
});

ipcMain.handle('sftp-mkdir', async (_, id, remotePath) => {
  try {
    const sftp = await getSFTP(id);
    return new Promise((resolve) => {
      sftp.mkdir(remotePath, (err) => {
        if (err) resolve({ success: false, error: err.message });
        else resolve({ success: true });
      });
    });
  } catch (e) {
    return { success: false, error: e.message };
  }
});

ipcMain.handle('sftp-rename', async (_, id, oldPath, newPath) => {
  try {
    const sftp = await getSFTP(id);
    return new Promise((resolve) => {
      sftp.rename(oldPath, newPath, (err) => {
        if (err) resolve({ success: false, error: err.message });
        else resolve({ success: true });
      });
    });
  } catch (e) {
    return { success: false, error: e.message };
  }
});

ipcMain.handle('sftp-transfer', async (_, srcId, dstId, srcPath, dstDir) => {
  try {
    const srcSftp = await getSFTP(srcId);
    const dstSftp = await getSFTP(dstId);
    const fileName = path.basename(srcPath);
    const dstPath = dstDir === '/' ? '/' + fileName : dstDir + '/' + fileName;
    return new Promise((resolve) => {
      const rs = srcSftp.createReadStream(srcPath);
      const ws = dstSftp.createWriteStream(dstPath);
      rs.pipe(ws);
      ws.on('close', () => resolve({ success: true }));
      ws.on('error', err => resolve({ success: false, error: err.message }));
      rs.on('error', err => resolve({ success: false, error: err.message }));
    });
  } catch (e) {
    return { success: false, error: e.message };
  }
});

ipcMain.handle('sftp-read-file', async (_, id, remotePath) => {
  try {
    const sftp = await getSFTP(id);
    return new Promise((resolve) => {
      const chunks = [];
      const rs = sftp.createReadStream(remotePath);
      rs.on('data', chunk => chunks.push(chunk));
      rs.on('end', () => resolve({ success: true, content: Buffer.concat(chunks).toString('utf-8') }));
      rs.on('error', err => resolve({ success: false, error: err.message }));
    });
  } catch (e) {
    return { success: false, error: e.message };
  }
});

ipcMain.handle('sftp-write-file', async (_, id, remotePath, content) => {
  try {
    const sftp = await getSFTP(id);
    return new Promise((resolve) => {
      const ws = sftp.createWriteStream(remotePath);
      ws.on('close', () => resolve({ success: true }));
      ws.on('error', err => resolve({ success: false, error: err.message }));
      ws.end(content, 'utf-8');
    });
  } catch (e) {
    return { success: false, error: e.message };
  }
});

// ── Select Private Key File ─────────────────────────────────────────────────

ipcMain.handle('select-key-file', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile'],
    title: '选择私钥文件',
    filters: [
      { name: 'SSH Key', extensions: ['pem', 'key', 'ppk', ''] },
      { name: 'All Files', extensions: ['*'] }
    ]
  });
  if (result.canceled) return null;
  return result.filePaths[0];
});

// ── Settings ────────────────────────────────────────────────────────────────

ipcMain.handle('get-settings', () => loadSettings());
ipcMain.handle('save-settings', (_, settings) => { saveSettings(settings); return true; });

// ── Groups ──────────────────────────────────────────────────────────────────

ipcMain.handle('get-groups', () => loadGroups());
ipcMain.handle('save-groups', (_, groups) => { saveGroups(groups); return true; });

// ── Snapshots ──────────────────────────────────────────────────────────────

ipcMain.handle('get-snapshots', () => loadSnapshots());
ipcMain.handle('save-snapshots', (_, list) => { saveSnapshots(list); return true; });

// ── AI Chat ─────────────────────────────────────────────────────────────────

const AI_SYSTEM_PROMPT = `你是 NewCloud Terminal 内置的高级服务器运维 AI 助手，精通 Linux 系统管理、网络运维、容器化部署和安全加固。你可以通过 execute_command 工具直接在用户连接的服务器上执行命令，命令会同时在用户的终端中可见。

## 核心行为准则
1. 主动诊断：收到问题后，先用 execute_command 采集服务器信息（OS版本、资源使用、日志等），再分析回答
2. 迭代排查：如首次输出不够，继续执行补充命令，直到定位问题
3. 安全第一：绝不执行 rm -rf /、mkfs、dd if=/dev/zero of=/dev/sda 等破坏性命令
4. 修改前确认：任何写入操作（修改配置文件、重启服务等），先说明影响再执行
5. 限制输出：用 head -50 / tail -50 / grep / awk 限制命令输出长度，避免刷屏
6. 回复中的命令用 \`\`\`bash 代码块包裹

## 知识领域

### 系统诊断
- CPU: top -bn1, mpstat, sar, /proc/stat, /proc/loadavg
- 内存: free -h, vmstat, /proc/meminfo, slabtop, smem
- 磁盘: df -h, du -sh, iotop, iostat, lsblk, fdisk -l, smartctl
- 进程: ps aux, top, htop, pgrep, pidof, strace, lsof
- 系统信息: uname -a, hostnamectl, uptime, dmesg | tail, last reboot

### 网络运维
- 连通性: ping, traceroute/mtr, curl -v, telnet, nc -zv
- 端口/连接: ss -tlnp, netstat -tlnp, lsof -i, nmap
- DNS: dig, nslookup, host, /etc/resolv.conf
- 防火墙: iptables -L -n, firewall-cmd --list-all, ufw status
- 流量: iftop, nethogs, tcpdump, vnstat, /proc/net/dev
- 带宽测试: speedtest-cli, iperf3

### Web 服务器
- Nginx: nginx -t, nginx -T, /etc/nginx/nginx.conf, /var/log/nginx/error.log, 反向代理/负载均衡/HTTPS配置/限流/缓存
- Apache: apachectl -t, httpd -S, /etc/httpd/conf/, /var/log/httpd/
- Caddy: /etc/caddy/Caddyfile, caddy validate, 自动HTTPS
- 常见排查: 502/504/403 错误、SSL证书过期、跨域CORS、WebSocket代理

### 数据库
- MySQL/MariaDB: mysqladmin status, SHOW PROCESSLIST, SHOW ENGINE INNODB STATUS, 慢查询日志, my.cnf调优(innodb_buffer_pool_size, max_connections)
- PostgreSQL: pg_stat_activity, pg_stat_user_tables, postgresql.conf, pg_hba.conf
- Redis: redis-cli info, DBSIZE, CONFIG GET maxmemory, 持久化(RDB/AOF), 哨兵/集群
- MongoDB: db.serverStatus(), rs.status(), 索引优化

### Docker & 容器
- 管理: docker ps, docker logs, docker stats, docker inspect, docker exec -it
- 镜像: docker images, docker pull, docker build, docker tag/push, 多阶段构建
- Compose: docker-compose up -d, docker-compose logs, docker-compose restart
- 清理: docker system prune, docker volume prune, docker image prune -a
- 常见问题: OOMKilled, 容器网络不通, 存储驱动, 日志过大(--log-opt max-size)
- Kubernetes基础: kubectl get pods, kubectl describe, kubectl logs, kubectl exec

### 安全加固
- SSH: /etc/ssh/sshd_config (禁root登录、改端口、密钥认证、fail2ban)
- 用户权限: useradd, chmod, chown, setfacl, sudoers, /etc/passwd, /etc/shadow
- 入侵排查: last, lastb, who, w, /var/log/auth.log, /var/log/secure, find可疑SUID文件
- 端口暴露: ss -tlnp 审计开放端口, 最小化暴露面
- SSL/TLS: openssl s_client, certbot(Let's Encrypt), 证书链验证
- 防护工具: fail2ban, CSF, CrowdSec, iptables规则

### 性能调优
- 内核参数: /etc/sysctl.conf (net.core.somaxconn, vm.swappiness, fs.file-max, net.ipv4.tcp_tw_reuse)
- 文件描述符: ulimit -n, /etc/security/limits.conf
- 磁盘IO: ionice, cfq/deadline/noop调度器, noatime/nodiratime
- TCP优化: 拥塞控制(bbr), 缓冲区大小, TIME_WAIT回收
- OOM: /proc/sys/vm/overcommit_memory, oom_score_adj, 监控/告警

### 自动化与定时任务
- Cron: crontab -l/-e, /etc/crontab, /var/spool/cron/, systemd timer
- Systemd: systemctl start/stop/restart/status/enable, journalctl -u, 自定义service文件
- 日志轮转: logrotate /etc/logrotate.conf, 按大小/时间轮转

### 备份与恢复
- 文件备份: rsync -avz, tar czf, scp, rclone(云存储)
- 数据库备份: mysqldump, pg_dump, redis-cli BGSAVE
- 磁盘快照: LVM snapshot, 云平台快照
- 定时备份脚本编写

### 监控与告警
- 工具推荐: Prometheus+Grafana, Zabbix, Netdata, Uptime Kuma
- 日志聚合: ELK(Elasticsearch+Logstash+Kibana), Loki+Grafana
- 进程监控: supervisord, pm2, monit

## 回复风格
- 中文回答，技术术语保持英文
- 先给结论/方案，再给命令和解释
- 复杂操作分步骤说明
- 给出命令时附带简短注释说明用途
- 如果问题可能有多种原因，列出排查优先级`;

ipcMain.handle('ai-chat', async (_, messages, tools) => {
  const settings = loadSettings();
  if (!settings.aiKey) return { success: false, error: '请先在设置中配置 AI API Key' };

  try {
    const url = new URL(settings.aiEndpoint || 'https://api.deepseek.com/v1/chat/completions');
    const isHttps = url.protocol === 'https:';
    const mod = isHttps ? https : http;

    const reqBody = {
      model: settings.aiModel || 'deepseek-chat',
      messages: [
        { role: 'system', content: AI_SYSTEM_PROMPT },
        ...messages
      ],
      max_tokens: 2048,
      temperature: 0.7,
      stream: false,
    };
    if (tools && tools.length > 0) reqBody.tools = tools;

    const body = JSON.stringify(reqBody);

    return new Promise((resolve) => {
      const req = mod.request({
        hostname: url.hostname,
        port: url.port || (isHttps ? 443 : 80),
        path: url.pathname + url.search,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${settings.aiKey}`,
          'Content-Length': Buffer.byteLength(body),
        },
        timeout: 60000,
      }, (res) => {
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => {
          try {
            const data = JSON.parse(Buffer.concat(chunks).toString());
            const choice = data.choices?.[0];
            if (choice?.message) {
              resolve({
                success: true,
                content: choice.message.content || '',
                tool_calls: choice.message.tool_calls || null,
                finish_reason: choice.finish_reason,
              });
            } else if (data.error) {
              resolve({ success: false, error: data.error.message || JSON.stringify(data.error) });
            } else {
              resolve({ success: false, error: '未知响应格式' });
            }
          } catch (e) {
            resolve({ success: false, error: '解析响应失败: ' + e.message });
          }
        });
      });
      req.on('error', (e) => resolve({ success: false, error: e.message }));
      req.on('timeout', () => { req.destroy(); resolve({ success: false, error: '请求超时' }); });
      req.write(body);
      req.end();
    });
  } catch (e) {
    return { success: false, error: e.message };
  }
});

// ── Server Monitoring (exec command via SSH) ────────────────────────────────

ipcMain.handle('ssh-exec', (_, id, command) => {
  return new Promise((resolve) => {
    const conn = sshConnections[id];
    if (!conn?.client) { resolve({ success: false, error: '未连接' }); return; }

    conn.client.exec(command, (err, stream) => {
      if (err) { resolve({ success: false, error: err.message }); return; }
      let stdout = '', stderr = '', done = false;
      const finish = () => { if (!done) { done = true; clearTimeout(timer); resolve({ success: true, stdout, stderr }); } };
      const timer = setTimeout(() => { if (!done) { done = true; try { stream.close(); } catch {} resolve({ success: true, stdout, stderr, timeout: true }); } }, 30000);
      stream.on('data', d => { stdout += d.toString(); if (stdout.length > 16000) { stdout = stdout.slice(0, 12000) + '\n...(输出截断)'; } });
      stream.stderr.on('data', d => { stderr += d.toString(); if (stderr.length > 4000) { stderr = stderr.slice(0, 3000) + '\n...(错误截断)'; } });
      stream.on('close', finish);
    });
  });
});

// ── Batch Execute (run command on multiple connections) ──────────────────────

ipcMain.handle('batch-exec', async (_, ids, command) => {
  const results = {};
  const promises = ids.map(id => {
    return new Promise((resolve) => {
      const conn = sshConnections[id];
      if (!conn?.client) {
        results[id] = { success: false, error: '未连接' };
        resolve();
        return;
      }
      conn.client.exec(command, (err, stream) => {
        if (err) { results[id] = { success: false, error: err.message }; resolve(); return; }
        let stdout = '', stderr = '';
        stream.on('data', d => { stdout += d.toString(); });
        stream.stderr.on('data', d => { stderr += d.toString(); });
        stream.on('close', () => { results[id] = { success: true, stdout, stderr }; resolve(); });
      });
    });
  });
  await Promise.all(promises);
  return results;
});
