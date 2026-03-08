const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('api', {
  // File path from drag & drop (contextIsolation safe)
  getFilePath: (file) => webUtils.getPathForFile(file),
  // Utilities
  openExternal: (url) => ipcRenderer.invoke('open-external', url),

  // Window
  minimize: () => ipcRenderer.invoke('win-minimize'),
  maximize: () => ipcRenderer.invoke('win-maximize'),
  close: () => ipcRenderer.invoke('win-close'),
  newWindow: () => ipcRenderer.invoke('new-window'),
  onWindowState: (cb) => ipcRenderer.on('window-state', (_, max) => cb(max)),

  // Connections CRUD
  getConnections: () => ipcRenderer.invoke('get-connections'),
  saveConnection: (conn) => ipcRenderer.invoke('save-connection', conn),
  deleteConnection: (id) => ipcRenderer.invoke('delete-connection', id),

  // SSH
  sshConnect: (config) => ipcRenderer.invoke('ssh-connect', config),
  sshWrite: (id, data) => ipcRenderer.invoke('ssh-write', id, data),
  sshResize: (id, cols, rows) => ipcRenderer.invoke('ssh-resize', id, cols, rows),
  sshDisconnect: (id) => ipcRenderer.invoke('ssh-disconnect', id),
  sshExec: (id, cmd) => ipcRenderer.invoke('ssh-exec', id, cmd),
  onSSHData: (cb) => ipcRenderer.on('ssh-data', (_, id, data) => cb(id, data)),
  onSSHClosed: (cb) => ipcRenderer.on('ssh-closed', (_, id) => cb(id)),

  // Telnet
  telnetConnect: (config) => ipcRenderer.invoke('telnet-connect', config),
  telnetWrite: (id, data) => ipcRenderer.invoke('telnet-write', id, data),
  telnetDisconnect: (id) => ipcRenderer.invoke('telnet-disconnect', id),

  // Local Shell
  localConnect: (config) => ipcRenderer.invoke('local-connect', config),
  localWrite: (id, data) => ipcRenderer.invoke('local-write', id, data),
  localResize: (id, cols, rows) => ipcRenderer.invoke('local-resize', id, cols, rows),
  localDisconnect: (id) => ipcRenderer.invoke('local-disconnect', id),

  // RDP / VNC (external launch)
  rdpLaunch: (config) => ipcRenderer.invoke('rdp-launch', config),
  vncLaunch: (config) => ipcRenderer.invoke('vnc-launch', config),

  // SFTP
  sftpList: (id, path) => ipcRenderer.invoke('sftp-list', id, path),
  sftpDownload: (id, path, name) => ipcRenderer.invoke('sftp-download', id, path, name),
  sftpDownloadTemp: (id, path, name) => ipcRenderer.invoke('sftp-download-temp', id, path, name),
  sftpDragStart: (filePath) => ipcRenderer.send('sftp-drag-start', filePath),
  sftpUpload: (id, path) => ipcRenderer.invoke('sftp-upload', id, path),
  sftpUploadFiles: (id, path, filePaths) => ipcRenderer.invoke('sftp-upload-files', id, path, filePaths),
  sftpDelete: (id, path, isDir) => ipcRenderer.invoke('sftp-delete', id, path, isDir),
  sftpMkdir: (id, path) => ipcRenderer.invoke('sftp-mkdir', id, path),
  sftpRename: (id, oldPath, newPath) => ipcRenderer.invoke('sftp-rename', id, oldPath, newPath),
  sftpReadFile: (id, path) => ipcRenderer.invoke('sftp-read-file', id, path),
  sftpWriteFile: (id, path, content) => ipcRenderer.invoke('sftp-write-file', id, path, content),
  sftpTransfer: (srcId, dstId, srcPath, dstDir) => ipcRenderer.invoke('sftp-transfer', srcId, dstId, srcPath, dstDir),

  // SOCKS Proxy
  socksStart: (id, port) => ipcRenderer.invoke('socks-start', id, port),
  socksStop: (id) => ipcRenderer.invoke('socks-stop', id),

  // Key file
  testConnection: (config) => ipcRenderer.invoke('test-connection', config),
  selectKeyFile: () => ipcRenderer.invoke('select-key-file'),

  // Version
  getVersion: () => ipcRenderer.invoke('get-version'),

  // Settings
  getSettings: () => ipcRenderer.invoke('get-settings'),
  saveSettings: (s) => ipcRenderer.invoke('save-settings', s),

  // Groups
  getGroups: () => ipcRenderer.invoke('get-groups'),
  saveGroups: (g) => ipcRenderer.invoke('save-groups', g),

  // Snapshots
  getSnapshots: () => ipcRenderer.invoke('get-snapshots'),
  saveSnapshots: (list) => ipcRenderer.invoke('save-snapshots', list),

  // AI
  aiChat: (messages, tools) => ipcRenderer.invoke('ai-chat', messages, tools),

  // Batch
  batchExec: (ids, cmd) => ipcRenderer.invoke('batch-exec', ids, cmd),
});
