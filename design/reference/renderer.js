// ── Protocol Types ──────────────────────────────────────────────────────────

const CONN_TYPES = {
  ssh:    { label: 'SSH',      icon: 'connSSH',    port: 22,   needsHost: true,  needsUser: true,  needsAuth: true,  hasSFTP: true,  hasTerminal: true  },
  telnet: { label: 'Telnet',   icon: 'connTelnet',  port: 23,   needsHost: true,  needsUser: false, needsAuth: false, hasSFTP: false, hasTerminal: true  },
  local:  { label: '本地终端', icon: 'connLocal',   port: 0,    needsHost: false, needsUser: false, needsAuth: false, hasSFTP: false, hasTerminal: true  },
  rdp:    { label: 'RDP',      icon: 'connRDP',     port: 3389, needsHost: true,  needsUser: true,  needsAuth: false, hasSFTP: false, hasTerminal: false },
  vnc:    { label: 'VNC',      icon: 'connVNC',     port: 5900, needsHost: true,  needsUser: false, needsAuth: false, hasSFTP: false, hasTerminal: false },
  ftp:    { label: 'FTP',      icon: 'connFTP',     port: 21,   needsHost: true,  needsUser: true,  needsAuth: false, hasSFTP: false, hasTerminal: false },
};

// ── State ────────────────────────────────────────────────────────────────────

const state = {
  connections: [],
  sessions: {},         // id -> { term, fitAddon, resizeObs, sftpOpen, sftpPath, monitorTimer }
  activeSessionId: null,
  selectedColor: '#89b4fa',
  editingId: null,
  aiMessages: [],       // { role, content }
  aiSending: false,
  connFilter: '',
  snippetFilter: '',
  collapsedGroups: {},
  broadcastMode: false,
};

// ── Init ─────────────────────────────────────────────────────────────────────

async function init() {
  state.connections = await api.getConnections();
  renderConnList();
  renderWelcomeServers();
  renderSnippets();
  loadSettings();

  // Inject version from package.json
  const ver = await api.getVersion();
  document.querySelectorAll('#welcome-version, #about-version').forEach(el => el.textContent = 'v' + ver);

  // AI input handler
  const aiInput = document.getElementById('ai-input');
  aiInput?.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); App.sendAI(); }
  });
}

document.addEventListener('DOMContentLoaded', init);

// ── App namespace (replaces SSH) ─────────────────────────────────────────────

const App = {
  // ── Panel Switching ────────────────────────────────────────────────────

  switchPanel(name) {
    document.querySelectorAll('.act-btn').forEach(b => b.classList.toggle('active', b.dataset.panel === name));
    document.querySelectorAll('.side-panel').forEach(p => p.classList.toggle('active', p.id === 'panel-' + name));
    if (name === 'docker') App.refreshDocker();
  },

  // ── Connection Dialog ──────────────────────────────────────────────────

  setConnType(type) {
    const cfg = CONN_TYPES[type] || CONN_TYPES.ssh;
    document.querySelectorAll('.conn-type-btn').forEach(b => b.classList.toggle('active', b.dataset.type === type));
    // Re-inject icons for newly activated buttons
    document.querySelectorAll('#conn-type-grid i[data-icon]').forEach(el => {
      const name = el.dataset.icon; const size = parseInt(el.dataset.size || '18');
      if (ICONS[name]) el.innerHTML = icon(name, size);
    });
    document.getElementById('host-row').style.display = cfg.needsHost ? '' : 'none';
    document.getElementById('user-row').style.display = cfg.needsUser ? '' : 'none';
    document.getElementById('auth-row').style.display = cfg.needsAuth ? '' : 'none';
    document.getElementById('password-row').style.display = cfg.needsAuth ? '' : 'none';
    document.getElementById('key-row').style.display = 'none';
    document.getElementById('jump-host-row').style.display = type === 'ssh' ? '' : 'none';
    document.getElementById('tunnel-row').style.display = type === 'ssh' ? '' : 'none';
    if (cfg.needsHost) document.getElementById('conn-port').value = cfg.port || 22;
    state._connType = type;
  },

  showAddDialog(editConn) {
    state.editingId = editConn?.id || null;
    document.getElementById('modal-title').textContent = editConn ? '编辑连接' : '新建连接';
    document.getElementById('conn-id').value = editConn?.id || '';
    document.getElementById('conn-name').value = editConn?.name || '';
    document.getElementById('conn-group').value = editConn?.group || '';
    document.getElementById('conn-host').value = editConn?.host || '';
    document.getElementById('conn-user').value = editConn?.username || 'root';
    document.getElementById('conn-password').value = editConn?.password || '';
    document.getElementById('conn-key-path').value = editConn?.privateKey || '';
    App.setConnType(editConn?.type || 'ssh');
    if (editConn?.port) document.getElementById('conn-port').value = editConn.port;
    App.setAuthType(editConn?.authType || 'password');
    App.pickColor(null, editConn?.color || '#89b4fa');

    // Jump host
    const jh = editConn?.jumpHost || {};
    document.getElementById('jump-host').value = jh.host || '';
    document.getElementById('jump-port').value = jh.port || 22;
    document.getElementById('jump-user').value = jh.username || '';
    document.getElementById('jump-password').value = jh.password || '';
    if (jh.host) document.getElementById('jump-host-fields').style.display = '';

    // Tunnels
    document.getElementById('tunnel-list').innerHTML = '';
    (editConn?.tunnels || []).forEach(t => App.addTunnelRow(t));

    // Populate group datalist
    const groups = [...new Set(state.connections.map(c => c.group).filter(Boolean))];
    const dl = document.getElementById('group-datalist');
    dl.innerHTML = groups.map(g => `<option value="${escapeHtml(g)}">`).join('');

    document.getElementById('modal-overlay').style.display = 'flex';
    document.getElementById('conn-name').focus();
  },

  closeDialog() {
    document.getElementById('modal-overlay').style.display = 'none';
    state.editingId = null;
  },

  setAuthType(type) {
    document.querySelectorAll('.auth-btn').forEach(b => b.classList.toggle('active', b.dataset.auth === type));
    document.getElementById('password-row').style.display = type === 'password' ? '' : 'none';
    document.getElementById('key-row').style.display = type === 'key' ? '' : 'none';
  },

  pickColor(el, color) {
    if (el) color = el.dataset.color;
    state.selectedColor = color;
    document.querySelectorAll('.color-dot').forEach(d => d.classList.toggle('active', d.dataset.color === color));
  },

  async selectKeyFile() {
    const p = await api.selectKeyFile();
    if (p) document.getElementById('conn-key-path').value = p;
  },

  getFormData() {
    const type = state._connType || 'ssh';
    const cfg = CONN_TYPES[type] || CONN_TYPES.ssh;
    const authType = document.querySelector('.auth-btn.active')?.dataset.auth || 'password';
    const data = {
      id: document.getElementById('conn-id').value || undefined,
      type,
      name: document.getElementById('conn-name').value.trim() || (type === 'local' ? '本地终端' : '未命名'),
      group: document.getElementById('conn-group').value.trim() || '',
      host: cfg.needsHost ? document.getElementById('conn-host').value.trim() : '',
      port: cfg.needsHost ? (parseInt(document.getElementById('conn-port').value) || cfg.port) : 0,
      username: cfg.needsUser ? (document.getElementById('conn-user').value.trim() || 'root') : '',
      authType: cfg.needsAuth ? authType : 'none',
      password: cfg.needsAuth && authType === 'password' ? document.getElementById('conn-password').value : '',
      privateKey: cfg.needsAuth && authType === 'key' ? document.getElementById('conn-key-path').value : '',
      color: state.selectedColor,
    };
    // Jump host
    if (type === 'ssh') {
      const jHost = document.getElementById('jump-host').value.trim();
      if (jHost) {
        data.jumpHost = { host: jHost, port: parseInt(document.getElementById('jump-port').value) || 22, username: document.getElementById('jump-user').value.trim(), password: document.getElementById('jump-password').value, authType: 'password' };
      }
      // Tunnels
      const tunnelRows = document.querySelectorAll('.tunnel-entry');
      if (tunnelRows.length > 0) {
        data.tunnels = Array.from(tunnelRows).map(row => ({
          type: row.querySelector('.tunnel-type')?.value || 'local',
          localPort: parseInt(row.querySelector('.tunnel-lport')?.value) || 0,
          remoteHost: row.querySelector('.tunnel-rhost')?.value || '127.0.0.1',
          remotePort: parseInt(row.querySelector('.tunnel-rport')?.value) || 0,
        })).filter(t => t.localPort && t.remotePort);
      }
    }
    return data;
  },

  addTunnelRow(t) {
    const list = document.getElementById('tunnel-list');
    const row = document.createElement('div');
    row.className = 'tunnel-entry';
    row.style.cssText = 'display:flex;gap:4px;align-items:center;margin-bottom:4px';
    row.innerHTML = `
      <select class="tunnel-type" style="width:60px;background:var(--bg);border:1px solid var(--border);border-radius:4px;color:var(--text);padding:4px;font-size:12px">
        <option value="local" ${(!t || t.type === 'local') ? 'selected' : ''}>本地</option>
        <option value="remote" ${t?.type === 'remote' ? 'selected' : ''}>远程</option>
      </select>
      <input class="tunnel-lport" type="number" placeholder="本地端口" value="${t?.localPort || ''}" style="width:70px;background:var(--bg);border:1px solid var(--border);border-radius:4px;color:var(--text);padding:4px;font-size:12px">
      <span style="color:var(--text3)">→</span>
      <input class="tunnel-rhost" type="text" placeholder="127.0.0.1" value="${t?.remoteHost || '127.0.0.1'}" style="width:90px;background:var(--bg);border:1px solid var(--border);border-radius:4px;color:var(--text);padding:4px;font-size:12px">
      <input class="tunnel-rport" type="number" placeholder="远程端口" value="${t?.remotePort || ''}" style="width:70px;background:var(--bg);border:1px solid var(--border);border-radius:4px;color:var(--text);padding:4px;font-size:12px">
      <button onclick="this.parentElement.remove()" style="background:none;border:none;color:var(--danger);cursor:pointer;font-size:14px">×</button>`;
    list.appendChild(row);
  },

  async saveDialog() {
    const data = App.getFormData();
    const cfg = CONN_TYPES[data.type] || CONN_TYPES.ssh;
    if (cfg.needsHost && !data.host) { showToast('请填写主机地址', 'error'); return null; }
    const saved = await api.saveConnection(data);
    state.connections = await api.getConnections();
    renderConnList();
    App.closeDialog();
    showToast('连接已保存', 'success');
    return saved;
  },

  async saveAndConnect() {
    const saved = await App.saveDialog();
    if (saved) App.connect(saved.id);
  },

  async testConnection() {
    const data = App.getFormData();
    const cfg = CONN_TYPES[data.type] || CONN_TYPES.ssh;
    if (cfg.needsHost && !data.host) { showToast('请填写主机地址', 'error'); return; }
    const btn = document.getElementById('test-conn-btn');
    btn.disabled = true; btn.textContent = '测试中...';
    try {
      const r = await api.testConnection(data);
      if (r.success) { showToast(`✓ 连接成功 (${r.time || 0}ms)`, 'success'); }
      else showToast('✗ 连接失败: ' + (r.error || ''), 'error');
    } catch (e) { showToast('测试异常: ' + e.message, 'error'); }
    btn.disabled = false; btn.textContent = '测试连接';
  },

  async deleteConn(id) {
    if (!confirm('确定删除这个连接？')) return;
    await api.deleteConnection(id);
    if (state.sessions[id]) App.closeSession(id);
    state.connections = await api.getConnections();
    renderConnList();
    showToast('已删除', 'success');
  },

  filterConnections(val) {
    state.connFilter = val.toLowerCase();
    renderConnList();
  },

  // ── Connect / Disconnect ───────────────────────────────────────────────

  async connect(id) {
    const conn = state.connections.find(c => c.id === id);
    if (!conn) return;

    const type = conn.type || 'ssh';
    const cfg = CONN_TYPES[type] || CONN_TYPES.ssh;

    if (state.sessions[id]) { App.switchToSession(id); return; }

    // Non-terminal protocols: launch external app
    if (!cfg.hasTerminal) {
      if (type === 'rdp') {
        showToast('正在启动远程桌面...', '');
        const r = await api.rdpLaunch(conn);
        if (r.success) showToast('已启动 RDP 连接', 'success');
        else showToast('RDP 启动失败: ' + r.error, 'error');
      } else if (type === 'vnc') {
        showToast('正在启动 VNC 客户端...', '');
        const r = await api.vncLaunch(conn);
        if (r.success) showToast('已启动 VNC 连接', 'success');
        else showToast(r.error, 'error');
      } else if (type === 'ftp') {
        showToast('FTP 文件管理功能即将推出', '');
      }
      return;
    }

    // Terminal protocols: SSH, Telnet, Local Shell
    const label = type === 'local' ? '本地终端' : conn.host;
    showToast('正在连接 ' + label + '...', '');

    let result;
    if (type === 'ssh') result = await api.sshConnect(conn);
    else if (type === 'telnet') result = await api.telnetConnect(conn);
    else if (type === 'local') result = await api.localConnect(conn);
    else { showToast('不支持的协议', 'error'); return; }

    if (!result.success) { showToast('连接失败: ' + result.error, 'error'); return; }

    // Toolbar info
    const hostInfo = type === 'local'
      ? '本地终端'
      : (conn.username ? escapeHtml(conn.username) + '@' : '') + escapeHtml(conn.host);

    // SFTP button only for SSH
    const sftpBtn = cfg.hasSFTP
      ? `<button class="term-tool-btn" onclick="App.toggleSFTP('${id}')" id="sftp-btn-${id}">${icon('fileText',14)} SFTP</button>`
      : '';

    // Create terminal wrapper
    const wrapper = document.createElement('div');
    wrapper.className = 'term-wrapper';
    wrapper.id = 'session-' + id;
    wrapper.innerHTML = `
      <div class="term-toolbar">
        <div class="term-toolbar-left">
          <span style="color:${conn.color}">●</span>
          <span class="term-proto-badge">${cfg.label}</span>
          <span>${escapeHtml(conn.name)}</span>
          <span style="opacity:0.5">${hostInfo}</span>
          <div class="dash-bar" id="dash-${id}"></div>
        </div>
        <div class="term-toolbar-right">
          <button class="term-tool-btn" id="broadcast-btn-${id}" onclick="App.toggleBroadcast()" title="广播模式：输入同步到所有会话">${icon('send',14)} 广播</button>
          ${sftpBtn}
          <button class="term-tool-btn" onclick="App.disconnect('${id}')">
            ${icon('x',14)} 断开
          </button>
        </div>
      </div>
      <div class="term-container" id="term-container-${id}"></div>
      ${cfg.hasSFTP ? `
      <div class="sftp-resize-handle" id="sftp-resize-${id}"></div>
      <div class="sftp-panel" id="sftp-panel-${id}">
        <div class="sftp-header">
          <div class="sftp-path">
            ${icon('home',14)}
            <input class="sftp-path-input" id="sftp-path-${id}" value="/" onkeydown="if(event.key==='Enter') App.navigateSFTP('${id}', this.value)">
          </div>
          <div class="sftp-actions">
            <button class="sftp-action-btn" onclick="App.sftpRefresh('${id}')" title="刷新">${icon('refresh',14)}</button>
            <button class="sftp-action-btn" onclick="App.sftpUpload('${id}')" title="上传">${icon('upload',14)} 上传</button>
            <button class="sftp-action-btn" onclick="App.sftpDownloadSelected('${id}')" title="下载选中文件">${icon('download',14)} 下载</button>
            <button class="sftp-action-btn" onclick="App.sftpMkdir('${id}')" title="新建文件夹">${icon('folderPlus',14)}</button>
            <button class="sftp-action-btn" onclick="App.sftpCrossTransfer('${id}')" title="传输到其他服务器">${icon('transfer',14)} 传输</button>
          </div>
        </div>
        <div class="sftp-body" id="sftp-body-${id}">
          <div class="sftp-drop-overlay" id="sftp-drop-overlay-${id}">${icon('upload',32)}<span>松开上传文件</span></div>
          <table class="sftp-table"><thead><tr><th>名称</th><th>大小</th><th>修改时间</th><th style="width:80px">权限</th></tr></thead><tbody id="sftp-list-${id}"></tbody></table>
        </div>
        <div class="sftp-statusbar" id="sftp-status-${id}"></div>
      </div>` : ''}
    `;

    document.getElementById('workspace').appendChild(wrapper);
    document.getElementById('welcome-screen').style.display = 'none';

    // xterm.js
    const term = new Terminal({
      theme: {
        background: '#0a0a14', foreground: '#cdd6f4', cursor: '#89b4fa', cursorAccent: '#0a0a14',
        selectionBackground: 'rgba(137,180,250,0.3)',
        black: '#45475a', red: '#f38ba8', green: '#a6e3a1', yellow: '#f9e2af',
        blue: '#89b4fa', magenta: '#cba6f7', cyan: '#94e2d5', white: '#bac2de',
        brightBlack: '#585b70', brightRed: '#f38ba8', brightGreen: '#a6e3a1', brightYellow: '#f9e2af',
        brightBlue: '#89b4fa', brightMagenta: '#cba6f7', brightCyan: '#94e2d5', brightWhite: '#a6adc8',
      },
      fontFamily: "'Cascadia Code', 'Consolas', 'Courier New', monospace",
      fontSize: 14, lineHeight: 1.3, cursorBlink: true, scrollback: 10000, allowTransparency: true,
    });

    const fitAddon = new FitAddon.FitAddon();
    const webLinksAddon = new WebLinksAddon.WebLinksAddon((e, uri) => {
      e.preventDefault();
      api.openExternal(uri);
    });
    term.loadAddon(fitAddon);
    term.loadAddon(webLinksAddon);
    term.attachCustomKeyEventHandler(e => {
      if (e.type !== 'keydown') return true;
      if (e.ctrlKey && e.key === 'k') { e.preventDefault(); cmdPalette.open(); return false; }
      if (e.ctrlKey && e.shiftKey && e.key === 'P') { e.preventDefault(); cmdPalette.open(); return false; }
      if (e.ctrlKey && e.key === 'r') { e.preventDefault(); App.reconnect(); return false; }
      if (e.ctrlKey && e.key === 'n') { e.preventDefault(); App.showAddDialog(); return false; }
      if (e.ctrlKey && e.key === 'w') { e.preventDefault(); App.closeSession(id); return false; }
      if (e.key === 'F11') { e.preventDefault(); api.maximize(); return false; }
      return true;
    });
    term.open(document.getElementById('term-container-' + id));

    // Protocol-specific write and resize
    const writeAPI = type === 'telnet' ? api.telnetWrite : type === 'local' ? api.localWrite : api.sshWrite;
    const resizeAPI = type === 'local' ? api.localResize : type === 'ssh' ? api.sshResize : null;

    setTimeout(() => { fitAddon.fit(); if (resizeAPI) resizeAPI(id, term.cols, term.rows); }, 100);

    term.onData(data => {
      writeAPI(id, data);
      if (state.broadcastMode) {
        Object.keys(state.sessions).forEach(sid => {
          if (sid !== id && state.sessions[sid]) {
            const s = state.sessions[sid];
            const bType = state.connections.find(c => c.id === sid)?.type || 'ssh';
            const bWrite = bType === 'telnet' ? api.telnetWrite : bType === 'local' ? api.localWrite : api.sshWrite;
            bWrite(sid, data);
          }
        });
      }
    });

    const resizeObs = new ResizeObserver(() => {
      if (state.activeSessionId === id) { fitAddon.fit(); if (resizeAPI) resizeAPI(id, term.cols, term.rows); }
    });
    resizeObs.observe(document.getElementById('term-container-' + id));

    // Terminal right-click context menu
    document.getElementById('term-container-' + id)?.addEventListener('contextmenu', e => {
      e.preventDefault();
      const sel = term.getSelection();
      const items = [];
      if (sel) {
        items.push({ label: `${icon('copy',12)}  复制`, action: () => { navigator.clipboard.writeText(sel); showToast('已复制', 'success'); } });
      }
      items.push({ label: `${icon('clipboard',12)}  粘贴`, action: async () => {
        const text = await navigator.clipboard.readText();
        if (text) writeAPI(id, text);
      }});
      if (sel) {
        items.push({ label: `${icon('brain',12)}  AI 解释`, action: () => {
          App.switchPanel('ai');
          document.getElementById('ai-input').value = '请解释以下内容:\n' + sel;
          App.sendAI();
        }});
        items.push({ label: `${icon('search',12)}  搜索片段`, action: () => {
          App.switchPanel('snippets');
          document.getElementById('snippet-search').value = sel;
          App.filterSnippets(sel);
        }});
        // Send to other sessions
        const otherIds = Object.keys(state.sessions).filter(sid => sid !== id);
        if (otherIds.length > 0) {
          items.push({ label: `${icon('send',12)}  发送到其他会话`, action: () => {
            const otherItems = otherIds.map(sid => {
              const c = state.connections.find(cn => cn.id === sid);
              return { label: c?.name || sid, action: () => {
                const s = state.sessions[sid];
                const wAPI = (s?.type === 'telnet') ? api.telnetWrite : (s?.type === 'local') ? api.localWrite : api.sshWrite;
                wAPI(sid, sel); showToast('已发送到 ' + (c?.name || sid), 'success');
              }};
            });
            showCtxMenu(e.clientX + 10, e.clientY, otherItems);
          }});
        }
      }
      items.push({ label: `${icon('checkAll',12)}  全选`, action: () => { term.selectAll(); } });
      showCtxMenu(e.clientX, e.clientY, items);
    });

    // Monitoring only for SSH
    let monitorTimer = null;
    if (type === 'ssh') {
      monitorTimer = setInterval(() => App.updateDashboard(id), 5000);
      setTimeout(() => App.updateDashboard(id), 1500);
    }

    state.sessions[id] = { term, fitAddon, resizeObs, sftpOpen: false, sftpPath: '/', monitorTimer, type, resizeAPI };

    // SFTP empty area context menu
    const sftpBody = document.getElementById('sftp-body-' + id);
    if (sftpBody && !sftpBody._ctxBound) {
      sftpBody._ctxBound = true;
      sftpBody.addEventListener('contextmenu', e => {
        if (e.target.closest('tr[data-name]')) return; // let row handler take over
        e.preventDefault();
        const s = state.sessions[id]; if (!s) return;
        showCtxMenu(e.clientX, e.clientY, [
          { label: `${icon('folderPlus',12)} 新建文件夹`, action: () => App.sftpMkdir(id) },
          { label: `${icon('filePlus',12)} 新建文件`, action: () => App.sftpNewFile(id) },
          { label: `${icon('upload',12)} 上传文件`, action: () => App.sftpUpload(id) },
          { label: `${icon('checkAll',12)} 全选`, action: () => { const tbody = document.getElementById('sftp-list-' + id); if (tbody) { tbody.querySelectorAll('tr[data-name]').forEach(r => r.classList.add('selected')); s.sftpSelected = Array.from(tbody.querySelectorAll('tr[data-name]')).map(r => r._entry).filter(Boolean); } } },
          { label: `${icon('refresh',12)} 刷新`, action: () => App.sftpRefresh(id) },
        ]);
      });
    }

    // SFTP drag & drop upload
    if (sftpBody) {
      let dragCounter = 0;
      sftpBody.addEventListener('dragenter', e => { e.preventDefault(); dragCounter++; sftpBody.classList.add('drag-over'); });
      sftpBody.addEventListener('dragleave', e => { e.preventDefault(); dragCounter--; if (dragCounter <= 0) { dragCounter = 0; sftpBody.classList.remove('drag-over'); } });
      sftpBody.addEventListener('dragover', e => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
      sftpBody.addEventListener('drop', async e => {
        e.preventDefault(); dragCounter = 0; sftpBody.classList.remove('drag-over');
        const files = Array.from(e.dataTransfer.files);
        if (files.length === 0) return;
        const paths = files.map(f => api.getFilePath(f)).filter(Boolean);
        if (paths.length === 0) { showToast('无法获取文件路径', 'error'); return; }
        const s = state.sessions[id]; if (!s) return;
        showToast(`正在上传 ${paths.length} 个文件...`, 'info');
        const r = await api.sftpUploadFiles(id, s.sftpPath || '/', paths);
        if (r.success) { showToast('上传完成: ' + r.files.join(', '), 'success'); App.navigateSFTP(id, s.sftpPath || '/'); }
        else showToast('上传失败: ' + r.error, 'error');
      });
    }

    // SFTP resize handle
    const resizeHandle = document.getElementById('sftp-resize-' + id);
    const sftpPanel = document.getElementById('sftp-panel-' + id);
    if (resizeHandle && sftpPanel) {
      resizeHandle.addEventListener('mousedown', e => {
        e.preventDefault();
        const startY = e.clientY;
        const startH = sftpPanel.offsetHeight;
        const onMove = ev => { const newH = Math.max(100, startH - (ev.clientY - startY)); sftpPanel.style.flex = 'none'; sftpPanel.style.height = newH + 'px'; };
        const onUp = () => { document.removeEventListener('mousemove', onMove); document.removeEventListener('mouseup', onUp); fitAddon.fit(); };
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
      });
    }

    App.switchToSession(id);
    renderConnList();
    showToast('已连接: ' + conn.name, 'success');
  },

  async disconnect(id) {
    const session = state.sessions[id];
    const type = session?.type || 'ssh';
    if (type === 'telnet') await api.telnetDisconnect(id);
    else if (type === 'local') await api.localDisconnect(id);
    else await api.sshDisconnect(id);
    App.removeSession(id);
    showToast('已断开', '');
  },

  removeSession(id) {
    const session = state.sessions[id];
    if (session) {
      clearInterval(session.monitorTimer);
      session.resizeObs?.disconnect();
      session.term?.dispose();
      document.getElementById('session-' + id)?.remove();
      delete state.sessions[id];
    }
    if (state.activeSessionId === id) {
      const remaining = Object.keys(state.sessions);
      if (remaining.length > 0) App.switchToSession(remaining[remaining.length - 1]);
      else { state.activeSessionId = null; document.getElementById('welcome-screen').style.display = 'flex'; }
    }
    renderTabBar();
    renderConnList();
  },

  closeSession(id) { App.disconnect(id); },

  async reconnect(id) {
    if (!id) id = state.activeSessionId;
    if (!id) { showToast('没有活动会话', 'error'); return; }
    const conn = state.connections.find(c => c.id === id);
    if (!conn) { showToast('未找到连接配置', 'error'); return; }
    showToast('正在重连 ' + (conn.name || id) + '...', 'info');
    await App.disconnect(id);
    setTimeout(() => App.connect(id), 500);
  },

  switchToSession(id) {
    state.activeSessionId = id;
    Object.keys(state.sessions).forEach(sid => {
      document.getElementById('session-' + sid)?.classList.toggle('active', sid === id);
    });
    const session = state.sessions[id];
    if (session) {
      setTimeout(() => { session.fitAddon.fit(); if (session.resizeAPI) session.resizeAPI(id, session.term.cols, session.term.rows); session.term.focus(); }, 50);
    }
    renderTabBar();
    renderConnList();
  },

  // ── Server Dashboard ───────────────────────────────────────────────────

  async updateDashboard(id) {
    if (!state.sessions[id]) return;
    const cmd = `echo __STAT_START__; echo __CPU__$(grep 'cpu ' /proc/stat | awk '{u=$2+$4; t=$2+$4+$5; printf "%.0f", u/t*100}'); free | awk '/Mem:/{printf "__MEM__%d_%d_%d\\n", $3/$2*100, $3/1024, $2/1024}'; df / | tail -1 | awk '{printf "__DISK__%s\\n",$5}'; cat /proc/loadavg | awk '{printf "__LOAD__%s %s %s\\n",$1,$2,$3}'; cat /proc/net/dev | awk '/eth0|ens|enp|wlan/{gsub(/:/,""); printf "__NET__%s_%s\\n",$2,$10}'; echo __STAT_END__`;
    const r = await api.sshExec(id, cmd);
    if (!r.success) return;
    const out = r.stdout || '';
    const cpuM = out.match(/__CPU__(\d+)/); const memM = out.match(/__MEM__(\d+)_(\d+)_(\d+)/);
    const diskM = out.match(/__DISK__(\d+)%?/); const loadM = out.match(/__LOAD__(.+)/);
    const netM = out.match(/__NET__(\d+)_(\d+)/);
    if (!cpuM || !memM) return;
    const cpu = +cpuM[1], memPct = +memM[1], memUsed = +memM[2], memTotal = +memM[3];
    const diskPct = diskM ? +diskM[1] : 0;
    const loadAvg = loadM ? loadM[1] : '-';
    // Network speed (delta from last reading)
    let netRx = 0, netTx = 0;
    if (netM) {
      const rx = +netM[1], tx = +netM[2];
      const prev = state.sessions[id]._netPrev;
      if (prev) { netRx = Math.max(0, rx - prev.rx); netTx = Math.max(0, tx - prev.tx); }
      state.sessions[id]._netPrev = { rx, tx };
    }
    const fmtSpeed = (b) => { const s = b / 5; if (s > 1048576) return (s/1048576).toFixed(1)+'MB/s'; if (s > 1024) return (s/1024).toFixed(0)+'KB/s'; return s.toFixed(0)+'B/s'; };
    state.sessions[id]._dashboard = { cpu, mem: memPct, disk: diskPct, load: loadAvg, netRx, netTx, memUsed, memTotal };
    const bar = document.getElementById('dash-' + id);
    if (!bar) return;
    const cpuColor = cpu > 80 ? '#f38ba8' : cpu > 50 ? '#f9e2af' : '#a6e3a1';
    const memColor = memPct > 80 ? '#f38ba8' : memPct > 50 ? '#f9e2af' : '#a6e3a1';
    const diskColor = diskPct > 80 ? '#f38ba8' : '#89b4fa';
    bar.innerHTML = `
      <div class="dash-card" title="Load: ${loadAvg}">CPU <div class="dash-bar-mini"><div class="dash-bar-fill" style="width:${cpu}%;background:${cpuColor}"></div></div><span class="dash-val">${cpu}%</span></div>
      <div class="dash-card">MEM <div class="dash-bar-mini"><div class="dash-bar-fill" style="width:${memPct}%;background:${memColor}"></div></div><span class="dash-val">${memUsed}M/${memTotal}M</span></div>
      <div class="dash-card">DISK <div class="dash-bar-mini"><div class="dash-bar-fill" style="width:${diskPct}%;background:${diskColor}"></div></div><span class="dash-val">${diskPct}%</span></div>
      <div class="dash-card" style="font-size:10px" title="↓${fmtSpeed(netRx)} ↑${fmtSpeed(netTx)}">NET <span class="dash-val">↓${fmtSpeed(netRx)} ↑${fmtSpeed(netTx)}</span></div>
    `;
    if (!bar._clickBound) { bar._clickBound = true; bar.style.cursor = 'pointer'; bar.addEventListener('click', () => App.showDetailDashboard(id)); }
    renderWelcomeServers();
  },

  async showDetailDashboard(id) {
    if (!state.sessions[id]) return;
    const d = state.sessions[id]._dashboard || {};
    // Fetch extra: top processes, disk mounts, docker
    const cmds = [
      `ps aux --sort=-%cpu | head -11 | awk 'NR>1{printf "%s %s%% %s%% %s\\n",$1,$3,$4,$11}'`,
      `df -h | awk 'NR>1{printf "%s %s %s %s %s\\n",$1,$2,$3,$4,$5,$6}'`,
      `docker ps --format '{{.Names}}|{{.Status}}|{{.Image}}|{{.Ports}}' 2>/dev/null || echo __NO_DOCKER__`,
    ];
    const [rProc, rDisk, rDocker] = await Promise.all(cmds.map(c => api.sshExec(id, c)));
    const procLines = (rProc.stdout || '').trim().split('\n').filter(Boolean).slice(0, 10);
    const diskLines = (rDisk.stdout || '').trim().split('\n').filter(Boolean);
    const dockerLines = (rDocker.stdout || '').includes('__NO_DOCKER__') ? [] : (rDocker.stdout || '').trim().split('\n').filter(Boolean);
    const overlay = document.createElement('div');
    overlay.className = 'input-dialog-overlay';
    const cpuColor = d.cpu > 80 ? '#f38ba8' : d.cpu > 50 ? '#f9e2af' : '#a6e3a1';
    const memColor = d.mem > 80 ? '#f38ba8' : d.mem > 50 ? '#f9e2af' : '#a6e3a1';
    const fmtSpeed = (b) => { const s = b / 5; if (s > 1048576) return (s/1048576).toFixed(1)+'MB/s'; if (s > 1024) return (s/1024).toFixed(0)+'KB/s'; return s.toFixed(0)+'B/s'; };
    let html = `<div class="input-dialog" style="max-width:650px;max-height:80vh;overflow-y:auto">
      <div class="input-dialog-title">${icon('monitor',16)} 服务器详细监控</div>
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr 1fr;gap:8px;margin-bottom:12px">
        <div style="background:var(--bg-deep);border-radius:6px;padding:8px;text-align:center"><div style="font-size:10px;color:var(--text3)">CPU</div><div style="font-size:18px;font-weight:600;color:${cpuColor}">${d.cpu}%</div></div>
        <div style="background:var(--bg-deep);border-radius:6px;padding:8px;text-align:center"><div style="font-size:10px;color:var(--text3)">内存</div><div style="font-size:18px;font-weight:600;color:${memColor}">${d.memUsed||0}M/${d.memTotal||0}M</div></div>
        <div style="background:var(--bg-deep);border-radius:6px;padding:8px;text-align:center"><div style="font-size:10px;color:var(--text3)">磁盘</div><div style="font-size:18px;font-weight:600">${d.disk}%</div></div>
        <div style="background:var(--bg-deep);border-radius:6px;padding:8px;text-align:center"><div style="font-size:10px;color:var(--text3)">网速</div><div style="font-size:12px;font-weight:600">↓${fmtSpeed(d.netRx||0)}<br>↑${fmtSpeed(d.netTx||0)}</div></div>
      </div>
      <div style="font-size:10px;color:var(--text3);margin-bottom:4px">Load: ${d.load || '-'}</div>`;
    // Processes
    html += `<div style="margin-top:8px"><div style="font-size:12px;font-weight:600;margin-bottom:4px;color:var(--text2)">进程 TOP 10</div>
      <table style="width:100%;font-size:11px;color:var(--text2);border-collapse:collapse"><tr style="color:var(--text3)"><th style="text-align:left;padding:2px 4px">用户</th><th>CPU%</th><th>MEM%</th><th style="text-align:left;padding-left:8px">命令</th></tr>`;
    procLines.forEach(l => { const p = l.split(' '); html += `<tr><td style="padding:2px 4px">${escapeHtml(p[0])}</td><td style="text-align:center">${p[1]}</td><td style="text-align:center">${p[2]}</td><td style="padding-left:8px;max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(p.slice(3).join(' '))}</td></tr>`; });
    html += `</table></div>`;
    // Disk mounts
    html += `<div style="margin-top:10px"><div style="font-size:12px;font-weight:600;margin-bottom:4px;color:var(--text2)">磁盘挂载</div>
      <table style="width:100%;font-size:11px;color:var(--text2);border-collapse:collapse"><tr style="color:var(--text3)"><th style="text-align:left;padding:2px 4px">设备</th><th>容量</th><th>已用</th><th>可用</th><th>使用%</th></tr>`;
    diskLines.forEach(l => { const p = l.split(' ').filter(Boolean); if (p.length >= 5) html += `<tr><td style="padding:2px 4px;max-width:120px;overflow:hidden;text-overflow:ellipsis">${escapeHtml(p[0])}</td><td style="text-align:center">${p[1]}</td><td style="text-align:center">${p[2]}</td><td style="text-align:center">${p[3]}</td><td style="text-align:center">${p[4]}</td></tr>`; });
    html += `</table></div>`;
    // Docker containers
    if (dockerLines.length > 0) {
      html += `<div style="margin-top:10px"><div style="font-size:12px;font-weight:600;margin-bottom:4px;color:var(--text2)">Docker 容器</div>
        <table style="width:100%;font-size:11px;color:var(--text2);border-collapse:collapse"><tr style="color:var(--text3)"><th style="text-align:left;padding:2px 4px">名称</th><th>状态</th><th style="text-align:left;padding-left:4px">镜像</th><th style="text-align:left;padding-left:4px">端口</th></tr>`;
      dockerLines.forEach(l => { const [name, status, image, ports] = l.split('|'); const sColor = (status||'').includes('Up') ? '#a6e3a1' : '#f38ba8'; html += `<tr><td style="padding:2px 4px">${escapeHtml(name||'')}</td><td style="color:${sColor};text-align:center">${escapeHtml((status||'').substring(0,15))}</td><td style="padding-left:4px;max-width:120px;overflow:hidden;text-overflow:ellipsis">${escapeHtml(image||'')}</td><td style="padding-left:4px;font-size:10px">${escapeHtml((ports||'').substring(0,30))}</td></tr>`; });
      html += `</table></div>`;
    }
    html += `<div class="input-dialog-btns" style="margin-top:14px"><button class="input-dialog-btn cancel">关闭</button></div></div>`;
    overlay.innerHTML = html;
    document.body.appendChild(overlay);
    overlay.querySelector('.cancel').addEventListener('click', () => overlay.remove());
    overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
  },

  // ── Broadcast ──────────────────────────────────────────────────────────

  toggleBroadcast() {
    state.broadcastMode = !state.broadcastMode;
    // Update all broadcast buttons
    Object.keys(state.sessions).forEach(sid => {
      const btn = document.getElementById('broadcast-btn-' + sid);
      if (btn) btn.classList.toggle('active', state.broadcastMode);
    });
    showToast(state.broadcastMode ? '广播模式已开启，输入将同步到所有会话' : '广播模式已关闭', state.broadcastMode ? 'success' : '');
  },

  // ── Docker ─────────────────────────────────────────────────────────────

  async refreshDocker() {
    const body = document.getElementById('docker-panel-body');
    if (!body) return;
    const id = state.activeSessionId;
    if (!id || !state.sessions[id] || state.sessions[id].type !== 'ssh') {
      body.innerHTML = '<div style="padding:16px;color:var(--text3);font-size:13px;text-align:center">请先连接一个SSH会话</div>';
      return;
    }
    body.innerHTML = '<div style="padding:16px;color:var(--text3);font-size:12px;text-align:center">加载中...</div>';
    const r = await api.sshExec(id, `docker ps -a --format '{{.ID}}|{{.Names}}|{{.Image}}|{{.Status}}|{{.Ports}}|{{.State}}' 2>/dev/null`);
    if (!r.success || !r.stdout?.trim()) {
      body.innerHTML = '<div style="padding:16px;color:var(--text3);font-size:13px;text-align:center">未检测到Docker或无容器</div>';
      return;
    }
    const lines = r.stdout.trim().split('\n').filter(Boolean);
    let html = '';
    lines.forEach(l => {
      const [cid, name, image, status, ports, cstate] = l.split('|');
      const running = (cstate || '').toLowerCase() === 'running';
      const color = running ? '#a6e3a1' : '#f38ba8';
      const shortId = (cid || '').substring(0, 12);
      html += `<div class="docker-container-card" style="padding:8px 12px;border-bottom:1px solid var(--border)">
        <div style="display:flex;align-items:center;gap:6px;margin-bottom:4px">
          <span style="color:${color};font-size:10px">●</span>
          <span style="font-weight:600;font-size:13px;color:var(--text)">${escapeHtml(name || '')}</span>
          <span style="font-size:10px;color:var(--text3);margin-left:auto">${escapeHtml(shortId)}</span>
        </div>
        <div style="font-size:11px;color:var(--text3);margin-bottom:2px">${escapeHtml(image || '')}</div>
        <div style="font-size:11px;color:var(--text2);margin-bottom:6px">${escapeHtml(status || '')}</div>
        ${ports ? `<div style="font-size:10px;color:var(--text3);margin-bottom:6px;word-break:break-all">${escapeHtml(ports)}</div>` : ''}
        <div style="display:flex;gap:4px">
          ${running ? `<button class="action-btn outline small" onclick="App.dockerAction('${id}','${shortId}','stop')" style="font-size:11px;padding:2px 8px">${icon('stop',10)} 停止</button>
          <button class="action-btn outline small" onclick="App.dockerAction('${id}','${shortId}','restart')" style="font-size:11px;padding:2px 8px">${icon('rotateCw',10)} 重启</button>`
          : `<button class="action-btn outline small" onclick="App.dockerAction('${id}','${shortId}','start')" style="font-size:11px;padding:2px 8px">${icon('play',10)} 启动</button>`}
          <button class="action-btn outline small" onclick="App.dockerLogs('${id}','${escapeHtml(name)}')" style="font-size:11px;padding:2px 8px">${icon('code',10)} 日志</button>
          <button class="action-btn outline small" onclick="App.dockerExec('${id}','${escapeHtml(name)}')" style="font-size:11px;padding:2px 8px">${icon('play',10)} 终端</button>
        </div>
      </div>`;
    });
    body.innerHTML = html;
  },

  async dockerAction(id, cid, action) {
    showToast(`正在${action === 'stop' ? '停止' : action === 'start' ? '启动' : '重启'}容器...`, 'info');
    const r = await api.sshExec(id, `docker ${action} ${cid}`);
    if (r.success) { showToast(`容器已${action === 'stop' ? '停止' : action === 'start' ? '启动' : '重启'}`, 'success'); App.refreshDocker(); }
    else showToast('操作失败: ' + (r.error || r.stdout), 'error');
  },

  async dockerLogs(id, name) {
    const r = await api.sshExec(id, `docker logs --tail 100 "${name}" 2>&1`);
    const overlay = document.createElement('div');
    overlay.className = 'input-dialog-overlay';
    overlay.innerHTML = `<div class="input-dialog" style="max-width:700px;max-height:80vh">
      <div class="input-dialog-title">${icon('docker',16)} ${escapeHtml(name)} 日志</div>
      <pre style="background:var(--bg-deep);border-radius:6px;padding:10px;font-size:11px;color:var(--text2);max-height:50vh;overflow:auto;white-space:pre-wrap;word-break:break-all;font-family:var(--font-mono)">${escapeHtml(r.stdout || r.error || '无日志')}</pre>
      <div class="input-dialog-btns"><button class="input-dialog-btn cancel">关闭</button></div>
    </div>`;
    document.body.appendChild(overlay);
    overlay.querySelector('.cancel').addEventListener('click', () => overlay.remove());
    overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
  },

  dockerExec(id, name) {
    // Write docker exec command into the terminal
    const s = state.sessions[id];
    if (!s) return;
    const cmd = `docker exec -it ${name} /bin/sh -c "[ -x /bin/bash ] && exec /bin/bash || exec /bin/sh"\n`;
    const bType = state.connections.find(c => c.id === id)?.type || 'ssh';
    const writeAPI = bType === 'telnet' ? api.telnetWrite : bType === 'local' ? api.localWrite : api.sshWrite;
    writeAPI(id, cmd);
    App.switchToSession(id);
  },

  // ── SFTP ───────────────────────────────────────────────────────────────

  toggleSFTP(id) {
    const session = state.sessions[id];
    if (!session) return;
    session.sftpOpen = !session.sftpOpen;
    document.getElementById('sftp-panel-' + id)?.classList.toggle('visible', session.sftpOpen);
    document.getElementById('sftp-btn-' + id)?.classList.toggle('active', session.sftpOpen);
    if (session.sftpOpen) App.navigateSFTP(id, session.sftpPath || '/');
    setTimeout(() => { session.fitAddon.fit(); api.sshResize(id, session.term.cols, session.term.rows); }, 100);
  },

  async navigateSFTP(id, remotePath) {
    const session = state.sessions[id];
    if (!session) return;
    remotePath = remotePath.replace(/\\/g, '/').replace(/\/+$/, '') || '/';
    session.sftpPath = remotePath;
    const pathEl = document.getElementById('sftp-path-' + id);
    if (pathEl) pathEl.value = remotePath;

    const tbody = document.getElementById('sftp-list-' + id);
    const sftpBody = document.getElementById('sftp-body-' + id);
    const prevScroll = sftpBody ? sftpBody.scrollTop : 0;
    const isFirstLoad = !tbody.querySelector('tr[data-name]');
    if (isFirstLoad) tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:var(--text3);padding:20px">加载中...</td></tr>';

    const result = await api.sftpList(id, remotePath);
    if (!result.success) { tbody.innerHTML = `<tr><td colspan="4" style="text-align:center;color:var(--danger);padding:20px">${result.error}</td></tr>`; return; }

    const entries = result.entries.sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    // Build new content in fragment, then swap atomically (no flash)
    const frag = document.createDocumentFragment();
    if (remotePath !== '/') {
      const parentPath = remotePath.split('/').slice(0, -1).join('/') || '/';
      const tr = document.createElement('tr');
      tr.innerHTML = `<td><span class="sftp-file-icon dir">${icon('folder',14)}</span>..</td><td></td><td></td><td></td>`;
      tr.addEventListener('dblclick', () => App.navigateSFTP(id, parentPath));
      frag.appendChild(tr);
    }
    session.sftpSelected = [];
    if (!session.sftpTempCache) session.sftpTempCache = {};
    let lastClickedIdx = -1;
    let totalSize = 0; let fileCount = 0; let dirCount = 0;
    const allRows = [];
    let hoverTimer = null;
    for (let ei = 0; ei < entries.length; ei++) {
      const entry = entries[ei];
      if (entry.isDirectory) dirCount++; else { fileCount++; totalSize += entry.size || 0; }
      const tr = document.createElement('tr');
      tr.draggable = true;
      tr.setAttribute('data-name', entry.name);
      const ficon = entry.isDirectory ? icon('folder',14) : getFileIcon(entry.name);
      const size = entry.isDirectory ? '-' : formatSize(entry.size);
      const time = new Date(entry.mtime).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
      const perms = entry.permissions || '';
      tr.innerHTML = `<td><span class="sftp-file-icon ${entry.isDirectory ? 'dir' : ''}">${ficon}</span>${escapeHtml(entry.name)}</td><td>${size}</td><td>${time}</td><td class="sftp-perms">${perms}</td>`;
      tr._entry = entry;
      tr._idx = ei;
      allRows.push(tr);

      // Hover: pre-download for drag-to-desktop (<50MB files)
      if (!entry.isDirectory && entry.size < 50 * 1024 * 1024) {
        tr.addEventListener('mouseenter', () => {
          if (session.sftpTempCache[entry.path]) return;
          hoverTimer = setTimeout(() => {
            if (!session.sftpTempCache[entry.path]) {
              session.sftpTempCache[entry.path] = 'loading';
              api.sftpDownloadTemp(id, entry.path, entry.name).then(r => {
                session.sftpTempCache[entry.path] = r.success ? r.path : null;
              });
            }
          }, 300);
        });
        tr.addEventListener('mouseleave', () => { clearTimeout(hoverTimer); });
      }

      // Click: select with Ctrl/Shift support
      tr.addEventListener('click', e => {
        if (e.shiftKey && lastClickedIdx >= 0) {
          if (!e.ctrlKey) allRows.forEach(r => r.classList.remove('selected'));
          const lo = Math.min(lastClickedIdx, ei), hi = Math.max(lastClickedIdx, ei);
          allRows.forEach((r, i) => { if (i >= lo && i <= hi) r.classList.add('selected'); });
        } else if (e.ctrlKey) {
          tr.classList.toggle('selected');
        } else {
          allRows.forEach(r => r.classList.remove('selected'));
          tr.classList.add('selected');
        }
        lastClickedIdx = ei;
        session.sftpSelected = allRows.filter(r => r.classList.contains('selected')).map(r => r._entry).filter(Boolean);
        App._sftpUpdateStatus(id, session, dirCount, fileCount, totalSize);
      });

      // Drag-to-desktop
      tr.addEventListener('dragstart', e => {
        const selected = (session.sftpSelected || []).filter(x => !x.isDirectory);
        if (selected.length === 0 && !entry.isDirectory) selected.push(entry);
        const cached = selected.map(x => session.sftpTempCache[x.path]).filter(p => p && p !== 'loading');
        if (cached.length > 0) {
          e.preventDefault();
          api.sftpDragStart(cached);
        } else {
          e.preventDefault();
          showToast('文件正在缓存中，鼠标悬停片刻后再拖拽', 'info');
        }
      });

      tr.addEventListener('dblclick', () => entry.isDirectory ? App.navigateSFTP(id, entry.path) : App.sftpDownload(id, entry.path, entry.name));

      // Context menu
      tr.addEventListener('contextmenu', e => {
        e.preventDefault();
        if (!tr.classList.contains('selected')) { allRows.forEach(r => r.classList.remove('selected')); tr.classList.add('selected'); session.sftpSelected = [entry]; }
        const sel = session.sftpSelected;
        const isArchive = /\.(tar\.gz|tgz|tar\.bz2|tar\.xz|tar|zip|gz|rar|7z)$/i.test(entry.name);
        const items = [];
        if (!entry.isDirectory) items.push({ label: `${icon('download',12)} 下载`, action: () => App.sftpDownload(id, entry.path, entry.name) });
        items.push({ label: `${icon('copy',12)} 复制路径`, action: () => { navigator.clipboard.writeText(entry.path); showToast('已复制: ' + entry.path, 'success'); } });
        items.push({ label: `${icon('edit',12)} 重命名`, action: () => App.sftpRenamePrompt(id, entry) });
        items.push({ label: `${icon('lock',12)} 修改权限`, action: () => App.sftpChmod(id, entry) });
        items.push({ label: `${icon('info',12)} 属性`, action: () => App.sftpProperties(id, entry) });
        if (sel.length > 0) items.push({ label: `${icon('package',12)} 压缩`, action: () => App.sftpCompress(id, sel) });
        if (isArchive) items.push({ label: `${icon('package',12)} 解压到当前目录`, action: () => App.sftpDecompress(id, entry) });
        // Cross-server transfer
        const otherSSH = Object.keys(state.sessions).filter(sid => sid !== id && state.sessions[sid]?.type === 'ssh');
        if (otherSSH.length > 0 && sel.length > 0) {
          items.push({ label: `${icon('transfer',12)} 传输到其他服务器`, action: () => App.sftpCrossTransfer(id, sel) });
        }
        items.push({ label: `${icon('folderPlus',12)} 新建文件夹`, action: () => App.sftpMkdir(id) });
        items.push({ label: `${icon('filePlus',12)} 新建文件`, action: () => App.sftpNewFile(id) });
        items.push({ label: `${icon('checkAll',12)} 全选`, action: () => { allRows.forEach(r => r.classList.add('selected')); session.sftpSelected = allRows.map(r => r._entry).filter(Boolean); App._sftpUpdateStatus(id, session, dirCount, fileCount, totalSize); } });
        items.push({ label: `${icon('refresh',12)} 刷新`, action: () => App.sftpRefresh(id) });
        if (sel.length > 1) items.push({ label: `${icon('x',12)} 删除选中 (${sel.length})`, danger: true, action: () => App.sftpDeleteSelected(id) });
        else items.push({ label: `${icon('x',12)} 删除`, danger: true, action: () => App.sftpDeleteConfirm(id, entry) });
        showCtxMenu(e.clientX, e.clientY, items);
      });
      frag.appendChild(tr);
    }

    // Swap content atomically
    tbody.innerHTML = '';
    tbody.appendChild(frag);

    // Ctrl+A select all
    const sftpPanel = document.getElementById('sftp-panel-' + id);
    if (sftpPanel && !sftpPanel._ctrlABound) {
      sftpPanel._ctrlABound = true;
      sftpPanel.addEventListener('keydown', e => {
        if (e.ctrlKey && e.key === 'a') {
          e.preventDefault();
          allRows.forEach(r => r.classList.add('selected'));
          session.sftpSelected = allRows.map(r => r._entry).filter(Boolean);
          App._sftpUpdateStatus(id, session, dirCount, fileCount, totalSize);
        }
      });
      sftpPanel.setAttribute('tabindex', '0');
    }
    // Status bar
    session._sftpCounts = { dirCount, fileCount, totalSize };
    App._sftpUpdateStatus(id, session, dirCount, fileCount, totalSize);
    // Restore scroll position
    if (sftpBody && prevScroll > 0) requestAnimationFrame(() => { sftpBody.scrollTop = prevScroll; });
  },

  _sftpUpdateStatus(id, session, dirCount, fileCount, totalSize) {
    const statusEl = document.getElementById('sftp-status-' + id);
    if (!statusEl) return;
    const sel = session.sftpSelected || [];
    if (sel.length > 0) {
      const selSize = sel.reduce((s, e) => s + (e.size || 0), 0);
      statusEl.textContent = `已选 ${sel.length} 项 (${formatSize(selSize)})  ·  Ctrl+单击多选  ·  Shift+单击范围选`;
    } else {
      statusEl.textContent = `${dirCount} 个文件夹, ${fileCount} 个文件, 共 ${formatSize(totalSize)}  ·  Ctrl+单击多选`;
    }
  },

  sftpRefresh(id) { const s = state.sessions[id]; if (s) App.navigateSFTP(id, s.sftpPath || '/'); },
  async sftpUpload(id) {
    const s = state.sessions[id]; if (!s) return;
    const r = await api.sftpUpload(id, s.sftpPath || '/');
    if (r.success) { showToast('上传完成: ' + r.files.join(', '), 'success'); App.navigateSFTP(id, s.sftpPath || '/'); }
    else if (r.error !== 'cancelled') showToast('上传失败: ' + r.error, 'error');
  },
  async sftpDownload(id, remotePath, fileName) {
    const r = await api.sftpDownload(id, remotePath, fileName);
    if (r.success) showToast('已下载: ' + r.path, 'success');
    else if (r.error !== 'cancelled') showToast('下载失败: ' + r.error, 'error');
  },
  async sftpDownloadSelected(id) {
    const s = state.sessions[id]; if (!s) return;
    const selected = (s.sftpSelected || []).filter(e => !e.isDirectory);
    if (selected.length === 0) { showToast('请先选择要下载的文件（单击选中，Ctrl+单击多选）', 'info'); return; }
    for (const entry of selected) {
      await App.sftpDownload(id, entry.path, entry.name);
    }
  },
  sftpMkdir(id) {
    const s = state.sessions[id]; if (!s) return;
    showInputDialog('新建文件夹', '文件夹名称', '', async (name) => {
      if (!name) return;
      const r = await api.sftpMkdir(id, (s.sftpPath === '/' ? '/' : s.sftpPath + '/') + name);
      if (r.success) { showToast('已创建: ' + name, 'success'); App.sftpRefresh(id); }
      else showToast('创建失败: ' + r.error, 'error');
    });
  },
  async sftpDeleteConfirm(id, entry) {
    if (!confirm(`确定删除 ${entry.name}？`)) return;
    const r = await api.sftpDelete(id, entry.path, entry.isDirectory);
    if (r.success) {
      showToast('已删除', 'success');
      // Remove row from DOM locally
      const tbody = document.getElementById('sftp-list-' + id);
      if (tbody) { const row = tbody.querySelector(`tr[data-name="${CSS.escape(entry.name)}"]`); if (row) row.remove(); }
    } else showToast('删除失败: ' + r.error, 'error');
  },
  sftpCompress(id, entries) {
    const s = state.sessions[id]; if (!s) return;
    const dir = s.sftpPath || '/';
    const names = entries.map(e => e.name);
    const defaultName = names.length === 1 ? names[0].replace(/\.[^.]+$/, '') : 'archive';
    const overlay = document.createElement('div');
    overlay.className = 'input-dialog-overlay';
    overlay.innerHTML = `<div class="input-dialog">
      <div class="input-dialog-title">${icon('package',16)} 压缩文件</div>
      <div style="font-size:12px;color:var(--text3);margin-bottom:10px">选中 ${names.length} 个项目：${names.slice(0,3).map(n => escapeHtml(n)).join(', ')}${names.length > 3 ? ' ...' : ''}</div>
      <label class="input-dialog-label">输出路径</label>
      <input class="input-dialog-input" id="compress-path" value="${escapeHtml(dir)}" style="margin-bottom:8px">
      <label class="input-dialog-label">文件名</label>
      <input class="input-dialog-input" id="compress-name" value="${escapeHtml(defaultName)}" style="margin-bottom:8px">
      <label class="input-dialog-label">压缩格式</label>
      <select class="input-dialog-input" id="compress-fmt" style="margin-bottom:12px">
        <option value="tar.gz">tar.gz (推荐)</option>
        <option value="zip">zip</option>
        <option value="tar.bz2">tar.bz2</option>
        <option value="tar.xz">tar.xz</option>
      </select>
      <div class="input-dialog-btns">
        <button class="input-dialog-btn cancel">取消</button>
        <button class="input-dialog-btn confirm">压缩</button>
      </div>
    </div>`;
    document.body.appendChild(overlay);
    const close = () => overlay.remove();
    overlay.querySelector('.cancel').addEventListener('click', close);
    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
    overlay.querySelector('.confirm').addEventListener('click', async () => {
      const outDir = overlay.querySelector('#compress-path').value.trim();
      const outName = overlay.querySelector('#compress-name').value.trim();
      const fmt = overlay.querySelector('#compress-fmt').value;
      if (!outName) { showToast('请输入文件名', 'error'); return; }
      close();
      const ext = fmt;
      const fullPath = (outDir === '/' ? '/' : outDir + '/') + outName + '.' + ext;
      const namesStr = names.map(n => `"${n}"`).join(' ');
      let cmd;
      if (fmt === 'zip') cmd = `cd "${dir}" && zip -r "${fullPath}" ${namesStr}`;
      else if (fmt === 'tar.bz2') cmd = `cd "${dir}" && tar cjf "${fullPath}" ${namesStr}`;
      else if (fmt === 'tar.xz') cmd = `cd "${dir}" && tar cJf "${fullPath}" ${namesStr}`;
      else cmd = `cd "${dir}" && tar czf "${fullPath}" ${namesStr}`;
      showToast('正在压缩...', 'info');
      const r = await api.sshExec(id, cmd);
      if (r.success) { showToast('压缩完成: ' + outName + '.' + ext, 'success'); App.navigateSFTP(id, s.sftpPath || '/'); }
      else showToast('压缩失败: ' + (r.error || r.output), 'error');
    });
    setTimeout(() => overlay.querySelector('#compress-name')?.focus(), 50);
  },
  async sftpDecompress(id, entry) {
    const s = state.sessions[id]; if (!s) return;
    const dir = s.sftpPath || '/';
    const name = entry.name;
    let cmd;
    if (/\.(tar\.gz|tgz)$/i.test(name)) cmd = `cd "${dir}" && tar xzf "${name}"`;
    else if (/\.tar\.bz2$/i.test(name)) cmd = `cd "${dir}" && tar xjf "${name}"`;
    else if (/\.tar\.xz$/i.test(name)) cmd = `cd "${dir}" && tar xJf "${name}"`;
    else if (/\.tar$/i.test(name)) cmd = `cd "${dir}" && tar xf "${name}"`;
    else if (/\.zip$/i.test(name)) cmd = `cd "${dir}" && unzip -o "${name}"`;
    else if (/\.gz$/i.test(name)) cmd = `cd "${dir}" && gunzip -k "${name}"`;
    else if (/\.rar$/i.test(name)) cmd = `cd "${dir}" && unrar x "${name}"`;
    else if (/\.7z$/i.test(name)) cmd = `cd "${dir}" && 7z x "${name}"`;
    else { showToast('不支持的压缩格式', 'error'); return; }
    showToast('正在解压...', 'info');
    const r = await api.sshExec(id, cmd);
    if (r.success) { showToast('解压完成', 'success'); App.sftpRefresh(id); }
    else showToast('解压失败: ' + (r.error || r.output), 'error');
  },
  sftpCrossTransfer(id, entries) {
    const s = state.sessions[id]; if (!s) return;
    const otherSSH = Object.keys(state.sessions).filter(sid => sid !== id && state.sessions[sid]?.type === 'ssh');
    if (otherSSH.length === 0) { showToast('没有其他已连接的SSH会话', 'error'); return; }
    const overlay = document.createElement('div');
    overlay.className = 'input-dialog-overlay';
    let serverOpts = otherSSH.map(sid => {
      const conn = state.connections.find(c => c.id === sid);
      return `<option value="${sid}">${escapeHtml(conn?.name || sid)} (${escapeHtml(conn?.host || '')})</option>`;
    }).join('');
    overlay.innerHTML = `<div class="input-dialog">
      <div class="input-dialog-title">${icon('transfer',16)} 跨服务器传输</div>
      <div style="font-size:12px;color:var(--text3);margin-bottom:10px">传输 ${entries.length} 个文件到其他服务器</div>
      <label class="input-dialog-label">目标服务器</label>
      <select class="input-dialog-input" id="xfer-target" style="margin-bottom:8px">${serverOpts}</select>
      <label class="input-dialog-label">目标路径</label>
      <input class="input-dialog-input" id="xfer-path" value="/" style="margin-bottom:12px">
      <div class="input-dialog-btns">
        <button class="input-dialog-btn cancel">取消</button>
        <button class="input-dialog-btn confirm">开始传输</button>
      </div>
    </div>`;
    document.body.appendChild(overlay);
    const close = () => overlay.remove();
    overlay.querySelector('.cancel').addEventListener('click', close);
    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
    overlay.querySelector('.confirm').addEventListener('click', async () => {
      const targetId = overlay.querySelector('#xfer-target').value;
      const targetPath = overlay.querySelector('#xfer-path').value.trim() || '/';
      close();
      showToast(`正在传输 ${entries.length} 个文件...`, 'info');
      let ok = 0, fail = 0;
      for (const entry of entries) {
        if (entry.isDirectory) { fail++; continue; }
        const r = await api.sftpTransfer(id, targetId, entry.path, targetPath);
        if (r.success) ok++; else fail++;
      }
      showToast(`传输完成: ${ok} 成功${fail ? ', ' + fail + ' 失败' : ''}`, ok ? 'success' : 'error');
      // Refresh target SFTP if open
      const ts = state.sessions[targetId];
      if (ts?.sftpOpen && ts.sftpPath === targetPath) App.navigateSFTP(targetId, targetPath);
    });
  },
  async sftpDeleteSelected(id) {
    const s = state.sessions[id]; if (!s) return;
    const sel = s.sftpSelected || [];
    if (sel.length === 0) return;
    if (!confirm(`确定删除选中的 ${sel.length} 项？`)) return;
    const tbody = document.getElementById('sftp-list-' + id);
    let ok = 0, fail = 0;
    for (const entry of sel) {
      const r = await api.sftpDelete(id, entry.path, entry.isDirectory);
      if (r.success) { ok++; if (tbody) { const row = tbody.querySelector(`tr[data-name="${CSS.escape(entry.name)}"]`); if (row) row.remove(); } }
      else fail++;
    }
    s.sftpSelected = [];
    showToast(`删除完成: ${ok} 成功${fail ? ', ' + fail + ' 失败' : ''}`, ok ? 'success' : 'error');
  },
  sftpNewFile(id) {
    const s = state.sessions[id]; if (!s) return;
    showInputDialog('新建文件', '文件名称', '', async (name) => {
      if (!name) return;
      const filePath = (s.sftpPath === '/' ? '/' : s.sftpPath + '/') + name;
      const r = await api.sshExec(id, `touch "${filePath}"`);
      if (r.success) { showToast('已创建: ' + name, 'success'); App.navigateSFTP(id, s.sftpPath || '/'); }
      else showToast('创建失败: ' + (r.error || r.output), 'error');
    });
  },
  sftpChmod(id, entry) {
    const s = state.sessions[id]; if (!s) return;
    const currentMode = entry.mode ? (entry.mode & 0o7777).toString(8).padStart(3, '0') : '';
    showInputDialog('修改权限', '权限值 (如 755, 644)', currentMode, async (mode) => {
      if (!mode || !/^\d{3,4}$/.test(mode)) { showToast('请输入有效的权限值（如 755）', 'error'); return; }
      const r = await api.sshExec(id, `chmod ${mode} "${entry.path}"`);
      if (r.success) {
        showToast('权限已修改: ' + mode, 'success');
        // Update permissions display locally
        const tbody = document.getElementById('sftp-list-' + id);
        const row = tbody?.querySelector(`tr[data-name="${CSS.escape(entry.name)}"]`);
        if (row) {
          const m = parseInt(mode, 8);
          const modeStr = (b) => ((b & 4) ? 'r' : '-') + ((b & 2) ? 'w' : '-') + ((b & 1) ? 'x' : '-');
          const permsStr = modeStr((m >> 6) & 7) + modeStr((m >> 3) & 7) + modeStr(m & 7);
          const permsTd = row.querySelector('.sftp-perms');
          if (permsTd) permsTd.textContent = permsStr;
          entry.mode = m;
          entry.permissions = permsStr;
        }
      } else showToast('修改失败: ' + (r.error || r.output), 'error');
    });
  },
  sftpProperties(id, entry) {
    const s = state.sessions[id]; if (!s) return;
    const props = [
      `名称: ${entry.name}`,
      `路径: ${entry.path}`,
      `类型: ${entry.isDirectory ? '文件夹' : '文件'}`,
      entry.isDirectory ? null : `大小: ${formatSize(entry.size)} (${(entry.size || 0).toLocaleString()} 字节)`,
      `权限: ${entry.permissions || '-'}`,
      `修改时间: ${new Date(entry.mtime).toLocaleString('zh-CN')}`,
    ].filter(Boolean);
    // Show as a dialog
    const overlay = document.createElement('div');
    overlay.className = 'input-dialog-overlay';
    overlay.innerHTML = `<div class="input-dialog">
      <div class="input-dialog-title">${icon('info',16)} 属性 - ${escapeHtml(entry.name)}</div>
      <div style="font-size:13px;color:var(--text2);line-height:1.8;font-family:var(--font-mono)">${props.map(p => escapeHtml(p)).join('<br>')}</div>
      <div class="input-dialog-btns" style="margin-top:14px">
        <button class="input-dialog-btn cancel">关闭</button>
        <button class="input-dialog-btn confirm">复制路径</button>
      </div>
    </div>`;
    document.body.appendChild(overlay);
    const close = () => overlay.remove();
    overlay.querySelector('.cancel').addEventListener('click', close);
    overlay.querySelector('.confirm').addEventListener('click', () => { navigator.clipboard.writeText(entry.path); showToast('已复制: ' + entry.path, 'success'); close(); });
    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
  },
  sftpRenamePrompt(id, entry) {
    showInputDialog('重命名', '新名称', entry.name, async (newName) => {
      if (!newName || newName === entry.name) return;
      const parentPath = entry.path.split('/').slice(0, -1).join('/') || '/';
      const r = await api.sftpRename(id, entry.path, (parentPath === '/' ? '/' : parentPath + '/') + newName);
      if (r.success) {
        // Update row locally
        const tbody = document.getElementById('sftp-list-' + id);
        const row = tbody?.querySelector(`tr[data-name="${CSS.escape(entry.name)}"]`);
        if (row) {
          const ficon = entry.isDirectory ? icon('folder',14) : getFileIcon(newName);
          row.querySelector('td').innerHTML = `<span class="sftp-file-icon ${entry.isDirectory ? 'dir' : ''}">${ficon}</span>${escapeHtml(newName)}`;
          row.setAttribute('data-name', newName);
          entry.name = newName;
          entry.path = (parentPath === '/' ? '/' : parentPath + '/') + newName;
        }
      } else showToast('重命名失败: ' + r.error, 'error');
    });
  },

  // ── AI Inspection & Advanced ───────────────────────────────────────────

  async aiInspection(id) {
    if (!id) id = state.activeSessionId;
    if (!id || !state.sessions[id]) { showToast('请先连接一个SSH会话', 'error'); return; }
    const conn = state.connections.find(c => c.id === id);
    const overlay = document.createElement('div');
    overlay.className = 'input-dialog-overlay';
    overlay.innerHTML = `<div class="input-dialog" style="max-width:750px;max-height:85vh;display:flex;flex-direction:column">
      <div class="input-dialog-title">${icon('shield',16)} AI 智能巡检 - ${escapeHtml(conn?.name || id)}</div>
      <div id="inspect-progress" style="padding:16px;flex:1;overflow-y:auto"></div>
      <div class="input-dialog-btns" style="margin-top:8px;flex-shrink:0">
        <button class="input-dialog-btn cancel">关闭</button>
        <button class="input-dialog-btn" id="inspect-copy-btn" style="display:none">复制报告</button>
      </div>
    </div>`;
    document.body.appendChild(overlay);
    overlay.querySelector('.cancel').addEventListener('click', () => overlay.remove());
    overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });

    const prog = overlay.querySelector('#inspect-progress');
    const steps = [
      { label: '系统信息', cmd: 'uname -a' },
      { label: '运行时间', cmd: 'uptime' },
      { label: '内存状态', cmd: 'free -h' },
      { label: '磁盘空间', cmd: 'df -h' },
      { label: '系统版本', cmd: 'cat /etc/os-release 2>/dev/null | head -5' },
      { label: 'CPU占用TOP', cmd: 'ps aux --sort=-%cpu | head -6' },
      { label: '内存占用TOP', cmd: 'ps aux --sort=-%mem | head -6' },
      { label: '登录记录', cmd: 'last -5 2>/dev/null' },
      { label: '监听端口', cmd: 'ss -tlnp 2>/dev/null | head -15' },
      { label: 'Docker容器', cmd: 'docker ps 2>/dev/null | head -10' },
      { label: '失败服务', cmd: 'systemctl list-units --state=failed 2>/dev/null | head -10' },
      { label: '内核日志', cmd: 'dmesg --level=err,warn 2>/dev/null | tail -10' },
      { label: '安全日志', cmd: 'cat /var/log/auth.log 2>/dev/null | tail -10 || journalctl -u sshd --no-pager -n 10 2>/dev/null' },
    ];

    // Render progress list
    prog.innerHTML = steps.map((s, i) => `<div class="inspect-step" id="inspect-step-${i}" style="display:flex;align-items:center;gap:8px;padding:5px 0;font-size:12px;color:var(--text3)">
      <span class="inspect-icon" style="width:18px;text-align:center">⏳</span>
      <span>${escapeHtml(s.label)}</span>
      <span style="opacity:0.4;font-family:var(--font-mono);font-size:10px;margin-left:auto">${escapeHtml(s.cmd.substring(0, 40))}</span>
    </div>`).join('') + `<div id="inspect-ai-step" style="display:flex;align-items:center;gap:8px;padding:5px 0;font-size:12px;color:var(--text3)">
      <span class="inspect-icon" style="width:18px;text-align:center">⏳</span>
      <span>AI 分析报告</span>
    </div>`;

    const results = [];
    for (let i = 0; i < steps.length; i++) {
      const el = overlay.querySelector(`#inspect-step-${i}`);
      if (!el) break;
      el.querySelector('.inspect-icon').textContent = '🔄';
      el.style.color = 'var(--primary)';
      const r = await api.sshExec(id, steps[i].cmd);
      results.push(`$ ${steps[i].cmd}\n${r.stdout || r.error || '(无输出)'}`);
      el.querySelector('.inspect-icon').textContent = r.success ? '✅' : '⚠️';
      el.style.color = r.success ? '#a6e3a1' : '#fab387';
    }

    // AI analysis phase
    const aiStep = overlay.querySelector('#inspect-ai-step');
    if (aiStep) { aiStep.querySelector('.inspect-icon').textContent = '🔄'; aiStep.style.color = 'var(--primary)'; }
    const serverInfo = results.join('\n\n');
    const prompt = `请对以下服务器巡检数据进行全面分析，生成一份专业的巡检报告。包含：1)系统概况 2)性能评估 3)安全检查 4)风险点 5)优化建议。用中文回答，使用Markdown格式，标题用##。\n\n${serverInfo}`;
    const aiResult = await api.aiChat([{ role: 'user', content: prompt }]);
    let report = '分析失败，请检查AI配置';
    if (aiResult.success && aiResult.content) report = aiResult.content;
    else if (aiResult.choices?.[0]?.message?.content) report = aiResult.choices[0].message.content;

    if (aiStep) { aiStep.querySelector('.inspect-icon').textContent = '✅'; aiStep.style.color = '#a6e3a1'; }

    // Render markdown report
    let renderedHtml = report;
    try { if (typeof marked !== 'undefined') renderedHtml = marked.parse(report); } catch(e) { renderedHtml = `<pre style="white-space:pre-wrap">${escapeHtml(report)}</pre>`; }

    prog.innerHTML = `<div class="inspect-report" style="background:var(--bg-deep);border-radius:8px;padding:16px;font-size:13px;color:var(--text);max-height:60vh;overflow-y:auto;line-height:1.7;user-select:text">${renderedHtml}</div>`;
    // Style markdown elements
    prog.querySelectorAll('h1,h2,h3').forEach(h => { h.style.cssText = 'color:var(--primary);margin:16px 0 8px;font-size:' + (h.tagName === 'H1' ? '18' : h.tagName === 'H2' ? '15' : '13') + 'px'; });
    prog.querySelectorAll('code').forEach(c => { c.style.cssText = 'background:rgba(137,180,250,0.1);padding:1px 4px;border-radius:3px;font-family:var(--font-mono);font-size:12px;color:#f9e2af'; });
    prog.querySelectorAll('pre').forEach(p => { p.style.cssText = 'background:rgba(0,0,0,0.3);padding:10px;border-radius:6px;overflow-x:auto;margin:8px 0'; });
    prog.querySelectorAll('ul,ol').forEach(l => { l.style.cssText = 'padding-left:20px;margin:6px 0'; });
    prog.querySelectorAll('strong').forEach(s => { s.style.color = '#cba6f7'; });
    prog.querySelectorAll('table').forEach(t => { t.style.cssText = 'border-collapse:collapse;width:100%;margin:8px 0;font-size:12px'; });
    prog.querySelectorAll('th,td').forEach(c => { c.style.cssText = 'border:1px solid var(--border);padding:4px 8px;text-align:left'; });
    prog.querySelectorAll('th').forEach(h => { h.style.background = 'rgba(137,180,250,0.1)'; });

    // Show copy button
    const copyBtn = overlay.querySelector('#inspect-copy-btn');
    copyBtn.style.display = '';
    copyBtn.addEventListener('click', () => {
      navigator.clipboard.writeText(report).then(() => showToast('报告已复制', 'success'));
    });
  },

  async serverSnapshot(id) {
    if (!id) id = state.activeSessionId;
    if (!id || !state.sessions[id]) { showToast('请先连接一个SSH会话', 'error'); return; }
    const conn = state.connections.find(c => c.id === id);
    const overlay = document.createElement('div');
    overlay.className = 'input-dialog-overlay';
    overlay.innerHTML = `<div class="input-dialog" style="max-width:500px">
      <div class="input-dialog-title">${icon('camera',16)} 拍摄配置快照 - ${escapeHtml(conn?.name || id)}</div>
      <div id="snap-progress" style="padding:12px"></div>
    </div>`;
    document.body.appendChild(overlay);
    overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
    const prog = overlay.querySelector('#snap-progress');

    const sections = [
      { key: 'system', label: '系统信息', cmd: 'uname -a; cat /etc/os-release 2>/dev/null | head -5; uptime' },
      { key: 'resources', label: '资源状态', cmd: 'free -h; echo "---"; df -h' },
      { key: 'packages', label: '已安装软件包', cmd: '(dpkg -l 2>/dev/null || rpm -qa 2>/dev/null) | head -200' },
      { key: 'ports', label: '监听端口', cmd: 'ss -tlnp 2>/dev/null || netstat -tlnp 2>/dev/null' },
      { key: 'crontab', label: '定时任务', cmd: 'crontab -l 2>/dev/null; for u in $(cut -f1 -d: /etc/passwd 2>/dev/null | head -20); do echo "==$u=="; crontab -u $u -l 2>/dev/null; done' },
      { key: 'services', label: '系统服务', cmd: 'systemctl list-units --type=service --state=running 2>/dev/null | head -50 || service --status-all 2>/dev/null | head -50' },
      { key: 'confighash', label: '关键配置Hash', cmd: 'md5sum /etc/ssh/sshd_config /etc/nginx/nginx.conf /etc/my.cnf /etc/mysql/my.cnf /etc/apache2/apache2.conf /etc/httpd/conf/httpd.conf /etc/redis/redis.conf /etc/php/*/fpm/php.ini 2>/dev/null' },
      { key: 'users', label: '用户与权限', cmd: 'cat /etc/passwd | grep -v nologin | grep -v /bin/false; echo "---SUDO---"; cat /etc/sudoers.d/* 2>/dev/null; grep -v "^#" /etc/sudoers 2>/dev/null | grep -v "^$" | head -20' },
      { key: 'firewall', label: '防火墙规则', cmd: 'iptables -L -n 2>/dev/null | head -40; echo "---UFW---"; ufw status 2>/dev/null; echo "---FIREWALLD---"; firewall-cmd --list-all 2>/dev/null' },
      { key: 'docker', label: 'Docker容器', cmd: 'docker ps -a --format "table {{.Names}}\t{{.Image}}\t{{.Status}}\t{{.Ports}}" 2>/dev/null | head -30' },
    ];

    prog.innerHTML = sections.map((s, i) => `<div id="snap-s-${i}" style="display:flex;align-items:center;gap:8px;padding:4px 0;font-size:12px;color:var(--text3)">
      <span class="snap-ico" style="width:18px;text-align:center">⏳</span><span>${s.label}</span>
    </div>`).join('');

    const snapData = {};
    for (let i = 0; i < sections.length; i++) {
      const el = overlay.querySelector(`#snap-s-${i}`);
      if (!el) break;
      el.querySelector('.snap-ico').textContent = '🔄'; el.style.color = 'var(--primary)';
      const r = await api.sshExec(id, sections[i].cmd);
      snapData[sections[i].key] = r.stdout || r.error || '';
      el.querySelector('.snap-ico').textContent = r.success ? '✅' : '⚠️';
      el.style.color = r.success ? '#a6e3a1' : '#fab387';
    }

    const snap = { time: Date.now(), host: conn?.name || id, hostAddr: conn?.host || '', sections: snapData };
    if (!state._snapshots) state._snapshots = await api.getSnapshots();
    state._snapshots.push(snap);
    if (state._snapshots.length > 50) state._snapshots.shift();
    await api.saveSnapshots(state._snapshots);

    prog.innerHTML = `<div style="text-align:center;padding:16px">
      <div style="font-size:32px;margin-bottom:8px">✅</div>
      <div style="font-size:14px;font-weight:600;color:var(--text)">快照已保存</div>
      <div style="font-size:12px;color:var(--text3);margin-top:4px">共 ${state._snapshots.length} 个快照 · ${Object.keys(snapData).length} 个采集项</div>
      <div class="input-dialog-btns" style="margin-top:14px">
        <button class="input-dialog-btn cancel">关闭</button>
        <button class="input-dialog-btn" id="snap-goto-compare" style="background:var(--primary)">查看快照管理</button>
      </div>
    </div>`;
    overlay.querySelector('.cancel').addEventListener('click', () => overlay.remove());
    overlay.querySelector('#snap-goto-compare').addEventListener('click', () => { overlay.remove(); App.showSnapshotCompare(); });
  },

  async showSnapshotCompare() {
    if (!state._snapshots) state._snapshots = await api.getSnapshots();
    const snaps = state._snapshots;
    if (!snaps || snaps.length === 0) { showToast('暂无快照，请先拍摄快照', 'error'); return; }
    const overlay = document.createElement('div');
    overlay.className = 'input-dialog-overlay';
    let rows = snaps.map((s, i) => {
      const sectionCount = s.sections ? Object.keys(s.sections).length : 0;
      return `<label style="display:flex;align-items:center;gap:8px;padding:8px 12px;cursor:pointer;border-bottom:1px solid rgba(255,255,255,0.05);transition:background 0.15s" onmouseover="this.style.background='rgba(137,180,250,0.05)'" onmouseout="this.style.background=''">
      <input type="checkbox" class="snap-check" data-idx="${i}" ${i >= snaps.length - 2 ? 'checked' : ''} style="accent-color:var(--primary)">
      <div style="flex:1;min-width:0">
        <div style="font-size:12px;font-weight:600;color:var(--text)">${escapeHtml(s.host)}${s.hostAddr ? ` <span style="color:var(--text3);font-weight:400">(${escapeHtml(s.hostAddr)})</span>` : ''}</div>
        <div style="font-size:11px;color:var(--text3)">${new Date(s.time).toLocaleString('zh-CN')} · ${sectionCount} 项</div>
      </div>
      <button class="snap-del-btn" data-idx="${i}" style="background:none;border:none;color:var(--danger);cursor:pointer;font-size:14px;padding:2px 6px;opacity:0.5" title="删除">×</button>
    </label>`;
    }).join('');

    overlay.innerHTML = `<div class="input-dialog" style="max-width:800px;max-height:90vh;display:flex;flex-direction:column">
      <div class="input-dialog-title">${icon('camera',16)} 快照管理与对比</div>
      <div style="display:flex;align-items:center;gap:8px;padding:0 0 10px;border-bottom:1px solid var(--border);margin-bottom:10px">
        <span style="font-size:12px;color:var(--text3)">共 ${snaps.length} 个快照</span>
        <span style="flex:1"></span>
        <button class="input-dialog-btn" id="snap-take-btn" style="font-size:11px;padding:4px 12px">拍摄新快照</button>
      </div>
      <div style="max-height:180px;overflow-y:auto;border:1px solid var(--border);border-radius:8px;margin-bottom:12px;background:var(--bg-deep)">${rows}</div>
      <div id="snap-compare-result" style="flex:1;overflow-y:auto;min-height:0"></div>
      <div class="input-dialog-btns" style="flex-shrink:0;margin-top:8px">
        <button class="input-dialog-btn cancel">关闭</button>
        ${snaps.length >= 2 ? '<button class="input-dialog-btn confirm" style="background:var(--primary)">对比选中</button>' : ''}
        ${snaps.length >= 2 ? '<button class="input-dialog-btn" id="snap-ai-btn" style="background:#cba6f7;display:none">AI 分析差异</button>' : ''}
      </div>
    </div>`;
    document.body.appendChild(overlay);
    overlay.querySelector('.cancel').addEventListener('click', () => overlay.remove());
    overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });

    overlay.querySelector('#snap-take-btn')?.addEventListener('click', async () => {
      overlay.remove(); await App.serverSnapshot();
    });

    overlay.querySelectorAll('.snap-del-btn').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation(); e.preventDefault();
        const idx = parseInt(btn.dataset.idx);
        state._snapshots.splice(idx, 1);
        await api.saveSnapshots(state._snapshots);
        overlay.remove(); App.showSnapshotCompare();
      });
    });

    let diffText = '';

    overlay.querySelector('.confirm')?.addEventListener('click', () => {
      const checked = Array.from(overlay.querySelectorAll('.snap-check:checked')).map(c => snaps[+c.dataset.idx]);
      if (checked.length < 2) { showToast('请至少选择2个快照', 'error'); return; }
      const a = checked[0], b = checked[checked.length - 1];
      const sectionLabels = { system: '系统信息', resources: '资源状态', packages: '软件包', ports: '监听端口', crontab: '定时任务', services: '系统服务', confighash: '配置文件Hash', users: '用户与权限', firewall: '防火墙规则', docker: 'Docker容器' };
      const res = overlay.querySelector('#snap-compare-result');
      const allKeys = [...new Set([...Object.keys(a.sections || {}), ...Object.keys(b.sections || {})])];

      let html = '';
      diffText = `快照对比: ${a.host}(${new Date(a.time).toLocaleString('zh-CN')}) vs ${b.host}(${new Date(b.time).toLocaleString('zh-CN')})\n\n`;

      for (const key of allKeys) {
        const label = sectionLabels[key] || key;
        const valA = (a.sections?.[key] || '').trim();
        const valB = (b.sections?.[key] || '').trim();
        const same = valA === valB;
        const badge = same
          ? '<span style="font-size:10px;padding:1px 6px;border-radius:3px;background:rgba(166,227,161,0.15);color:#a6e3a1">无变化</span>'
          : '<span style="font-size:10px;padding:1px 6px;border-radius:3px;background:rgba(243,139,168,0.15);color:#f38ba8">有变更</span>';

        html += `<div style="border:1px solid var(--border);border-radius:8px;margin-bottom:8px;overflow:hidden">
          <div style="padding:8px 12px;background:rgba(137,180,250,0.06);display:flex;align-items:center;gap:8px;cursor:pointer" onclick="this.nextElementSibling.style.display=this.nextElementSibling.style.display==='none'?'':'none'">
            <span style="font-size:12px;font-weight:600;color:var(--text)">${label}</span>${badge}
            <span style="margin-left:auto;font-size:10px;color:var(--text3)">点击${same ? '查看' : '展开差异'}</span>
          </div>
          <div style="display:${same ? 'none' : ''};max-height:200px;overflow-y:auto">
            <div style="display:grid;grid-template-columns:1fr 1fr;font-size:11px;font-family:var(--font-mono)">
              <div style="padding:8px;background:rgba(243,139,168,0.03);border-right:1px solid var(--border)">
                <div style="font-size:10px;color:var(--text3);margin-bottom:4px;font-family:var(--font-ui)">${escapeHtml(a.host)} · ${new Date(a.time).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'})}</div>
                <pre style="margin:0;white-space:pre-wrap;color:var(--text2);line-height:1.5">${escapeHtml(valA || '(无数据)')}</pre>
              </div>
              <div style="padding:8px;background:rgba(166,227,161,0.03)">
                <div style="font-size:10px;color:var(--text3);margin-bottom:4px;font-family:var(--font-ui)">${escapeHtml(b.host)} · ${new Date(b.time).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'})}</div>
                <pre style="margin:0;white-space:pre-wrap;color:var(--text2);line-height:1.5">${escapeHtml(valB || '(无数据)')}</pre>
              </div>
            </div>
          </div>
        </div>`;

        if (!same) {
          diffText += `【${label}】有变更\n--- ${a.host}\n${valA.substring(0, 500)}\n+++ ${b.host}\n${valB.substring(0, 500)}\n\n`;
        }
      }
      res.innerHTML = html;
      const aiBtn = overlay.querySelector('#snap-ai-btn');
      if (aiBtn) aiBtn.style.display = '';
    });

    // AI analysis
    overlay.querySelector('#snap-ai-btn')?.addEventListener('click', async () => {
      if (!diffText) { showToast('请先点击"对比选中"', 'error'); return; }
      const aiBtn = overlay.querySelector('#snap-ai-btn');
      aiBtn.disabled = true; aiBtn.textContent = 'AI 分析中...';
      const prompt = `请对以下两个时间点的服务器配置快照差异进行专业分析。指出：1)发生了哪些变更 2)是否有安全风险 3)变更是否合理 4)需要关注的点。用中文回答，使用Markdown格式。\n\n${diffText}`;
      const aiResult = await api.aiChat([{ role: 'user', content: prompt }]);
      let report = '分析失败，请检查AI配置';
      if (aiResult.success && aiResult.content) report = aiResult.content;
      else if (aiResult.choices?.[0]?.message?.content) report = aiResult.choices[0].message.content;

      let renderedHtml = report;
      try { if (typeof marked !== 'undefined') renderedHtml = marked.parse(report); } catch(e) { renderedHtml = `<pre style="white-space:pre-wrap">${escapeHtml(report)}</pre>`; }

      const res = overlay.querySelector('#snap-compare-result');
      res.innerHTML = `<div style="background:var(--bg-deep);border-radius:8px;padding:16px;font-size:13px;color:var(--text);line-height:1.7;user-select:text">${renderedHtml}</div>`;
      res.querySelectorAll('h1,h2,h3').forEach(h => { h.style.cssText = 'color:var(--primary);margin:14px 0 6px;font-size:' + (h.tagName === 'H1' ? '18' : h.tagName === 'H2' ? '15' : '13') + 'px'; });
      res.querySelectorAll('code').forEach(c => { c.style.cssText = 'background:rgba(137,180,250,0.1);padding:1px 4px;border-radius:3px;font-family:var(--font-mono);font-size:12px;color:#f9e2af'; });
      res.querySelectorAll('pre').forEach(p => { p.style.cssText = 'background:rgba(0,0,0,0.3);padding:10px;border-radius:6px;overflow-x:auto;margin:8px 0'; });
      res.querySelectorAll('strong').forEach(s => { s.style.color = '#cba6f7'; });
      aiBtn.disabled = false; aiBtn.textContent = 'AI 分析差异';
    });
  },

  async batchDeploy() {
    const sshSessions = Object.keys(state.sessions).filter(sid => state.sessions[sid]?.type === 'ssh');
    if (sshSessions.length === 0) { showToast('没有已连接的SSH会话', 'error'); return; }
    const overlay = document.createElement('div');
    overlay.className = 'input-dialog-overlay';
    let serverChecks = sshSessions.map(sid => {
      const conn = state.connections.find(c => c.id === sid);
      return `<label style="display:flex;align-items:center;gap:6px;padding:4px 0;font-size:12px"><input type="checkbox" class="deploy-server" value="${sid}" checked><span style="color:${conn?.color || '#89b4fa'}">●</span> ${escapeHtml(conn?.name || sid)}</label>`;
    }).join('');
    overlay.innerHTML = `<div class="input-dialog" style="max-width:600px">
      <div class="input-dialog-title">${icon('code',16)} 批量脚本部署</div>
      <label class="input-dialog-label">选择服务器</label>
      <div style="max-height:120px;overflow-y:auto;border:1px solid var(--border);border-radius:6px;padding:6px 10px;margin-bottom:8px">${serverChecks}</div>
      <label class="input-dialog-label">部署脚本</label>
      <textarea id="deploy-script" class="input-dialog-input" style="height:150px;font-family:var(--font-mono);font-size:12px;resize:vertical" placeholder="#!/bin/bash\n# 输入要在所有选中服务器上执行的脚本\n"></textarea>
      <div id="deploy-results" style="display:none;margin-top:10px"></div>
      <div class="input-dialog-btns">
        <button class="input-dialog-btn cancel">关闭</button>
        <button class="input-dialog-btn confirm" id="deploy-run-btn">执行部署</button>
      </div>
    </div>`;
    document.body.appendChild(overlay);
    const close = () => overlay.remove();
    overlay.querySelector('.cancel').addEventListener('click', close);
    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
    overlay.querySelector('.confirm').addEventListener('click', async () => {
      const script = overlay.querySelector('#deploy-script').value.trim();
      if (!script) { showToast('请输入脚本', 'error'); return; }
      const sids = Array.from(overlay.querySelectorAll('.deploy-server:checked')).map(c => c.value);
      if (sids.length === 0) { showToast('请选择服务器', 'error'); return; }
      const btn = overlay.querySelector('#deploy-run-btn');
      btn.disabled = true; btn.textContent = '执行中...';
      const resultsDiv = overlay.querySelector('#deploy-results');
      resultsDiv.style.display = '';
      resultsDiv.innerHTML = '<div style="font-size:12px;color:var(--text3)">正在执行...</div>';
      let html = '';
      for (const sid of sids) {
        const conn = state.connections.find(c => c.id === sid);
        const r = await api.sshExec(sid, script);
        const ok = r.success;
        html += `<div style="margin-bottom:8px;border:1px solid var(--border);border-radius:6px;padding:8px">
          <div style="font-size:12px;font-weight:600;color:${ok ? '#a6e3a1' : '#f38ba8'}">${ok ? '✓' : '✗'} ${escapeHtml(conn?.name || sid)}</div>
          <pre style="font-size:11px;color:var(--text2);margin:4px 0 0;white-space:pre-wrap;max-height:100px;overflow-y:auto;font-family:var(--font-mono)">${escapeHtml((r.stdout || r.error || '').substring(0, 500))}</pre>
        </div>`;
      }
      resultsDiv.innerHTML = html;
      btn.disabled = false; btn.textContent = '重新执行';
    });
  },

  // ── Smart Alerts ───────────────────────────────────────────────────────

  setupAlerts() {
    const id = state.activeSessionId;
    if (!id || !state.sessions[id]) { showToast('请先连接一个SSH会话', 'error'); return; }
    const overlay = document.createElement('div');
    overlay.className = 'input-dialog-overlay';
    const existing = state.sessions[id]._alerts || { cpuThreshold: 90, memThreshold: 90, diskThreshold: 90, enabled: false };
    overlay.innerHTML = `<div class="input-dialog" style="max-width:400px">
      <div class="input-dialog-title">${icon('alert',16)} 智能告警设置</div>
      <label class="input-dialog-label">CPU 阈值 (%)</label>
      <input class="input-dialog-input" id="alert-cpu" type="number" value="${existing.cpuThreshold}" min="1" max="100" style="margin-bottom:8px">
      <label class="input-dialog-label">内存 阈值 (%)</label>
      <input class="input-dialog-input" id="alert-mem" type="number" value="${existing.memThreshold}" min="1" max="100" style="margin-bottom:8px">
      <label class="input-dialog-label">磁盘 阈值 (%)</label>
      <input class="input-dialog-input" id="alert-disk" type="number" value="${existing.diskThreshold}" min="1" max="100" style="margin-bottom:12px">
      <div class="input-dialog-btns">
        <button class="input-dialog-btn cancel">取消</button>
        <button class="input-dialog-btn confirm">${existing.enabled ? '更新并继续监控' : '开启监控'}</button>
        ${existing.enabled ? '<button class="input-dialog-btn" id="alert-stop-btn" style="background:var(--danger)">停止监控</button>' : ''}
      </div>
    </div>`;
    document.body.appendChild(overlay);
    overlay.querySelector('.cancel').addEventListener('click', () => overlay.remove());
    overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
    overlay.querySelector('#alert-stop-btn')?.addEventListener('click', () => {
      if (state.sessions[id]?._alertTimer) { clearInterval(state.sessions[id]._alertTimer); state.sessions[id]._alertTimer = null; }
      state.sessions[id]._alerts = { ...existing, enabled: false };
      showToast('告警监控已停止', ''); overlay.remove();
    });
    overlay.querySelector('.confirm').addEventListener('click', () => {
      const cfg = {
        cpuThreshold: parseInt(overlay.querySelector('#alert-cpu').value) || 90,
        memThreshold: parseInt(overlay.querySelector('#alert-mem').value) || 90,
        diskThreshold: parseInt(overlay.querySelector('#alert-disk').value) || 90,
        enabled: true,
      };
      state.sessions[id]._alerts = cfg;
      if (state.sessions[id]._alertTimer) clearInterval(state.sessions[id]._alertTimer);
      state.sessions[id]._alertTimer = setInterval(() => App._checkAlerts(id), 15000);
      App._checkAlerts(id);
      showToast('告警监控已开启', 'success');
      overlay.remove();
    });
  },

  async _checkAlerts(id) {
    const s = state.sessions[id];
    if (!s || !s._alerts?.enabled) return;
    const d = s._dashboard;
    if (!d) return;
    const alerts = [];
    if (d.cpu > s._alerts.cpuThreshold) alerts.push(`CPU ${d.cpu}% > ${s._alerts.cpuThreshold}%`);
    if (d.mem > s._alerts.memThreshold) alerts.push(`内存 ${d.mem}% > ${s._alerts.memThreshold}%`);
    if (d.disk > s._alerts.diskThreshold) alerts.push(`磁盘 ${d.disk}% > ${s._alerts.diskThreshold}%`);
    if (alerts.length > 0) {
      const conn = state.connections.find(c => c.id === id);
      showToast(`⚠ ${conn?.name || id}: ${alerts.join(', ')}`, 'error');
    }
  },

  // ── SOCKS Proxy ───────────────────────────────────────────────────────

  startSocksProxy() {
    const id = state.activeSessionId;
    if (!id || !state.sessions[id] || state.sessions[id].type !== 'ssh') { showToast('请先连接一个SSH会话', 'error'); return; }
    const overlay = document.createElement('div');
    overlay.className = 'input-dialog-overlay';
    const existing = state.sessions[id]._socksPort;
    overlay.innerHTML = `<div class="input-dialog" style="max-width:380px">
      <div class="input-dialog-title">${icon('globe',16)} SSH SOCKS 代理</div>
      ${existing ? `<div style="font-size:12px;color:#a6e3a1;margin-bottom:10px">代理运行中: socks5://127.0.0.1:${existing}</div>` : ''}
      <label class="input-dialog-label">本地端口</label>
      <input class="input-dialog-input" id="socks-port" type="number" value="${existing || 1080}" min="1024" max="65535" style="margin-bottom:12px">
      <div class="input-dialog-btns">
        <button class="input-dialog-btn cancel">关闭</button>
        ${existing ? '<button class="input-dialog-btn" id="socks-stop" style="background:var(--danger)">停止代理</button>' : '<button class="input-dialog-btn confirm">启动代理</button>'}
      </div>
    </div>`;
    document.body.appendChild(overlay);
    overlay.querySelector('.cancel').addEventListener('click', () => overlay.remove());
    overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
    overlay.querySelector('#socks-stop')?.addEventListener('click', async () => {
      await api.sshExec(id, '__SOCKS_STOP__');
      const r = await api.socksStop(id);
      state.sessions[id]._socksPort = null;
      showToast('SOCKS代理已停止', '');
      overlay.remove();
    });
    overlay.querySelector('.confirm')?.addEventListener('click', async () => {
      const port = parseInt(overlay.querySelector('#socks-port').value) || 1080;
      const r = await api.socksStart(id, port);
      if (r.success) {
        state.sessions[id]._socksPort = port;
        showToast(`SOCKS5 代理已启动: 127.0.0.1:${port}`, 'success');
      } else {
        showToast('启动失败: ' + (r.error || ''), 'error');
      }
      overlay.remove();
    });
  },

  // ── Config Export/Import ──────────────────────────────────────────────

  async exportConfig() {
    const data = { connections: state.connections, settings: await api.getSettings(), groups: await api.getGroups(), exportTime: new Date().toISOString() };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = 'newcloud-config-' + new Date().toISOString().slice(0,10) + '.json'; a.click();
    URL.revokeObjectURL(url);
    showToast('配置已导出', 'success');
  },

  importConfig() {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = '.json';
    input.onchange = async (e) => {
      const file = e.target.files[0]; if (!file) return;
      const text = await file.text();
      try {
        const data = JSON.parse(text);
        if (data.connections) {
          for (const conn of data.connections) await api.saveConnection(conn);
          state.connections = await api.getConnections();
          renderConnList(); renderWelcomeServers();
        }
        if (data.settings) await api.saveSettings(data.settings);
        if (data.groups) await api.saveGroups(data.groups);
        showToast(`配置已导入: ${data.connections?.length || 0} 个连接`, 'success');
      } catch (err) { showToast('导入失败: ' + err.message, 'error'); }
    };
    input.click();
  },

  // ── AI ─────────────────────────────────────────────────────────────────

  askAI(text) {
    document.getElementById('ai-input').value = text;
    App.sendAI();
  },

  async sendAI() {
    const input = document.getElementById('ai-input');
    const text = input.value.trim();
    if (!text || state.aiSending) return;

    state.aiSending = true;
    document.getElementById('ai-send-btn').disabled = true;
    input.value = '';

    state.aiMessages.push({ role: 'user', content: text });
    renderAIChat();

    // Define tools if a server is connected
    const tools = state.activeSessionId && state.sessions[state.activeSessionId] ? [{
      type: 'function',
      function: {
        name: 'execute_command',
        description: '在当前连接的Linux服务器上执行shell命令，用于诊断问题、查看日志、检查服务状态等。',
        parameters: {
          type: 'object',
          properties: { command: { type: 'string', description: '要执行的shell命令' } },
          required: ['command']
        }
      }
    }] : undefined;

    // Prepare messages for API (strip UI-only fields)
    const apiMessages = () => state.aiMessages.map(m => {
      if (m.role === 'assistant' && m.tool_calls) return { role: 'assistant', content: m.content || '', tool_calls: m.tool_calls };
      if (m.role === 'tool') return { role: 'tool', tool_call_id: m.tool_call_id, content: m.content };
      return { role: m.role, content: m.content };
    });

    // AI tool-use loop (max 10 iterations)
    let loops = 10;
    while (loops-- > 0) {
      const chat = document.getElementById('ai-chat');
      const thinkEl = document.createElement('div');
      thinkEl.className = 'ai-thinking';
      thinkEl.innerHTML = `<div class="ai-thinking-dots"><span></span><span></span><span></span></div> AI ${loops < 9 ? '正在分析输出...' : '正在思考...'}`;
      chat.appendChild(thinkEl);
      chat.scrollTop = chat.scrollHeight;

      const result = await api.aiChat(apiMessages(), tools);
      thinkEl.remove();

      if (!result.success) {
        state.aiMessages.push({ role: 'assistant', content: result.error });
        break;
      }

      // AI wants to execute commands (function calling)
      if (result.tool_calls && result.tool_calls.length > 0) {
        state.aiMessages.push({ role: 'assistant', content: result.content || '', tool_calls: result.tool_calls });
        renderAIChat();

        for (const call of result.tool_calls) {
          if (call.function.name === 'execute_command') {
            let args;
            try { args = JSON.parse(call.function.arguments); } catch { args = { command: call.function.arguments }; }
            const cmd = args.command;

            // Write command to the main terminal so user can see it
            const sid = state.activeSessionId;
            const sess = state.sessions[sid];
            if (sess) {
              const wAPI = (sess.type === 'telnet') ? api.telnetWrite : (sess.type === 'local') ? api.localWrite : api.sshWrite;
              wAPI(sid, cmd + '\n');
            }

            // Capture output via exec for AI analysis
            const execResult = await api.sshExec(sid, cmd);
            let output = '';
            if (execResult.success) {
              output = (execResult.stdout + (execResult.stderr ? '\nSTDERR:\n' + execResult.stderr : '')).trim() || '(无输出)';
              if (output.length > 8000) output = output.slice(0, 8000) + '\n...(输出已截断)';
            } else {
              output = '执行失败: ' + execResult.error;
            }

            state.aiMessages.push({ role: 'tool', tool_call_id: call.id, content: output, _command: cmd });
          }
        }
        renderAIChat();
        continue; // Loop back for AI to analyze output
      }

      // Normal text response — done
      state.aiMessages.push({ role: 'assistant', content: result.content });
      break;
    }

    state.aiSending = false;
    document.getElementById('ai-send-btn').disabled = false;
    renderAIChat();
  },

  clearAI() {
    state.aiMessages = [];
    const chat = document.getElementById('ai-chat');
    chat.innerHTML = `<div class="ai-welcome">
      <div class="ai-avatar">${icon('brain',24)}</div>
      <p>你好！我是你的服务器运维 AI 助手。</p>
      <p class="ai-hint">试试问我：</p>
      <div class="ai-suggestions">
        <button class="ai-suggest-btn" onclick="App.askAI('如何查看Linux服务器的CPU和内存使用情况？')">查看 CPU/内存使用</button>
        <button class="ai-suggest-btn" onclick="App.askAI('帮我写一个Nginx反向代理配置')">写 Nginx 反代配置</button>
        <button class="ai-suggest-btn" onclick="App.askAI('Docker容器占用磁盘过大怎么清理？')">清理 Docker 磁盘</button>
        <button class="ai-suggest-btn" onclick="App.askAI('如何排查Linux服务器502错误？')">排查 502 错误</button>
      </div>
    </div>`;
  },

  execAICommand(cmd) {
    if (!state.activeSessionId || !state.sessions[state.activeSessionId]) {
      showToast('请先连接一台服务器', 'error');
      return;
    }
    const sess = state.sessions[state.activeSessionId];
    const wAPI = (sess.type === 'telnet') ? api.telnetWrite : (sess.type === 'local') ? api.localWrite : api.sshWrite;
    wAPI(state.activeSessionId, cmd + '\n');
    showToast('命令已发送到终端', 'success');
  },

  // ── Snippets ───────────────────────────────────────────────────────────

  filterSnippets(val) {
    state.snippetFilter = val.toLowerCase();
    renderSnippets();
  },

  execSnippet(cmd) {
    if (!state.activeSessionId || !state.sessions[state.activeSessionId]) {
      showToast('请先连接一台服务器', 'error');
      return;
    }
    api.sshWrite(state.activeSessionId, cmd + '\n');
    showToast('命令已执行', 'success');
  },

  // ── Batch Execution ────────────────────────────────────────────────────

  showBatchDialog() {
    const list = document.getElementById('batch-server-list');
    list.innerHTML = '';
    const connectedIds = Object.keys(state.sessions);
    if (connectedIds.length === 0) {
      list.innerHTML = '<div style="color:var(--text3);font-size:12px;padding:8px">没有已连接的服务器</div>';
    }
    for (const id of connectedIds) {
      const conn = state.connections.find(c => c.id === id);
      if (!conn) continue;
      const item = document.createElement('div');
      item.className = 'batch-server-item selected';
      item.dataset.id = id;
      item.innerHTML = `<div class="batch-dot" style="background:${conn.color}"></div>${escapeHtml(conn.name)}`;
      item.addEventListener('click', () => item.classList.toggle('selected'));
      list.appendChild(item);
    }
    document.getElementById('batch-results').style.display = 'none';
    document.getElementById('batch-command').value = '';
    document.getElementById('batch-overlay').style.display = 'flex';
  },

  closeBatchDialog() { document.getElementById('batch-overlay').style.display = 'none'; },

  async runBatch() {
    const cmd = document.getElementById('batch-command').value.trim();
    if (!cmd) { showToast('请输入命令', 'error'); return; }
    const selectedIds = [...document.querySelectorAll('.batch-server-item.selected')].map(el => el.dataset.id);
    if (selectedIds.length === 0) { showToast('请选择至少一台服务器', 'error'); return; }

    document.getElementById('batch-run-btn').textContent = '执行中...';
    const results = await api.batchExec(selectedIds, cmd);
    document.getElementById('batch-run-btn').textContent = '执行';

    const body = document.getElementById('batch-results-body');
    body.innerHTML = '';
    for (const id of selectedIds) {
      const conn = state.connections.find(c => c.id === id);
      const r = results[id];
      const card = document.createElement('div');
      card.className = 'batch-result-card';
      card.innerHTML = `
        <div class="batch-result-header">
          <div class="batch-dot" style="background:${conn?.color || '#89b4fa'}"></div>
          <span>${escapeHtml(conn?.name || id)}</span>
          <span style="color:${r?.success ? 'var(--success)' : 'var(--danger)'}">${r?.success ? icon('checkCircle',12) : icon('alertCircle',12)}</span>
        </div>
        <div class="batch-result-output">${escapeHtml(r?.stdout || r?.error || '无输出')}</div>
      `;
      body.appendChild(card);
    }
    document.getElementById('batch-results').style.display = '';
  },

  // ── Settings ───────────────────────────────────────────────────────────

  async saveSettingsUI() {
    const settings = {
      aiEndpoint: document.getElementById('set-ai-endpoint').value.trim(),
      aiModel: document.getElementById('set-ai-model').value.trim(),
      aiKey: document.getElementById('set-ai-key').value.trim(),
    };
    await api.saveSettings(settings);
    showToast('设置已保存', 'success');
  },
};

// ── Load settings into UI ────────────────────────────────────────────────────

async function loadSettings() {
  const s = await api.getSettings();
  document.getElementById('set-ai-endpoint').value = s.aiEndpoint || '';
  document.getElementById('set-ai-model').value = s.aiModel || '';
  document.getElementById('set-ai-key').value = s.aiKey || '';
}

// ── SSH Data Listeners ───────────────────────────────────────────────────────

api.onSSHData((id, data) => {
  const session = state.sessions[id];
  if (session?.term) session.term.write(data);
});

api.onSSHClosed((id) => {
  const session = state.sessions[id];
  if (session?.term) session.term.write('\r\n\x1b[33m[连接已断开]\x1b[0m\r\n');
  App.removeSession(id);
  renderConnList();
});

// ── Render Functions ─────────────────────────────────────────────────────────

function renderConnList() {
  const list = document.getElementById('conn-list');
  if (!list) return;
  list.innerHTML = '';

  let filtered = state.connections;
  if (state.connFilter) {
    filtered = filtered.filter(c =>
      c.name.toLowerCase().includes(state.connFilter) ||
      (c.host || '').toLowerCase().includes(state.connFilter) ||
      (c.group || '').toLowerCase().includes(state.connFilter) ||
      (c.type || 'ssh').toLowerCase().includes(state.connFilter)
    );
  }

  // Group connections
  const groups = {};
  const ungrouped = [];
  for (const conn of filtered) {
    if (conn.group) {
      (groups[conn.group] = groups[conn.group] || []).push(conn);
    } else {
      ungrouped.push(conn);
    }
  }

  // Render groups
  for (const [groupName, conns] of Object.entries(groups)) {
    const collapsed = state.collapsedGroups[groupName];
    const header = document.createElement('div');
    header.className = 'conn-group-header' + (collapsed ? ' collapsed' : '');
    header.innerHTML = `${icon('chevronDown',10)}
      <span>${escapeHtml(groupName)}</span><span class="conn-group-count">${conns.length}</span>`;
    header.addEventListener('click', () => {
      state.collapsedGroups[groupName] = !state.collapsedGroups[groupName];
      renderConnList();
    });
    list.appendChild(header);
    if (!collapsed) conns.forEach(conn => list.appendChild(createConnItem(conn)));
  }

  // Render ungrouped
  ungrouped.forEach(conn => list.appendChild(createConnItem(conn)));

  if (filtered.length === 0) {
    list.innerHTML = '<div style="text-align:center;color:var(--text3);padding:40px 12px;font-size:12px">还没有连接<br>点击 + 号新建</div>';
  }
}

function createConnItem(conn) {
  const isOnline = !!state.sessions[conn.id];
  const isActive = state.activeSessionId === conn.id;
  const type = conn.type || 'ssh';
  const cfg = CONN_TYPES[type] || CONN_TYPES.ssh;
  const hostLine = type === 'local' ? '本地终端'
    : (conn.username ? escapeHtml(conn.username) + '@' : '') + escapeHtml(conn.host || '') + (conn.port ? ':' + conn.port : '');
  const item = document.createElement('div');
  item.className = 'conn-item' + (isActive ? ' active' : '');
  item.innerHTML = `
    <div class="conn-dot" style="background:${conn.color || '#89b4fa'}"></div>
    <div class="conn-item-info">
      <div class="conn-item-name">${icon(cfg.icon, 12)} ${escapeHtml(conn.name)} <span class="conn-type-tag">${cfg.label}</span></div>
      <div class="conn-item-host">${hostLine}</div>
    </div>
    ${isOnline ? '<div class="conn-item-status online"></div>' : ''}
    <div class="conn-item-actions">
      <button class="conn-action-btn" onclick="event.stopPropagation(); App.showAddDialog(state.connections.find(c=>c.id==='${conn.id}'))">${icon('edit',12)}</button>
      <button class="conn-action-btn danger" onclick="event.stopPropagation(); App.deleteConn('${conn.id}')">${icon('trash',12)}</button>
    </div>`;
  item.addEventListener('dblclick', () => App.connect(conn.id));
  item.addEventListener('click', () => { if (state.sessions[conn.id]) App.switchToSession(conn.id); });
  return item;
}

function renderWelcomeServers() {
  const container = document.getElementById('welcome-servers');
  if (!container) return;
  if (state.connections.length === 0) { container.innerHTML = ''; return; }

  let html = `<div class="welcome-servers-title">${icon('server',12)} 我的服务器 (${state.connections.length})</div><div class="welcome-servers-grid">`;
  for (const conn of state.connections) {
    const type = conn.type || 'ssh';
    const cfg = CONN_TYPES[type] || CONN_TYPES.ssh;
    const isOnline = !!state.sessions[conn.id];
    const hostLine = type === 'local' ? '本地终端' : (conn.host || '') + ':' + (conn.port || cfg.port);
    html += `<div class="srv-card" ondblclick="App.connect('${conn.id}')">
      <div class="srv-card-header">
        <div class="srv-card-dot ${isOnline ? 'online' : 'offline'}"></div>
        <div class="srv-card-name">${escapeHtml(conn.name)}</div>
        <span class="srv-card-badge">${cfg.label}</span>
      </div>
      <div class="srv-card-host">${escapeHtml(hostLine)}</div>
      ${isOnline && state.sessions[conn.id]?._dashboard ? renderMiniDashboard(conn.id) : ''}
    </div>`;
  }
  html += '</div>';
  container.innerHTML = html;
}

function renderMiniDashboard(id) {
  const d = state.sessions[id]?._dashboard;
  if (!d) return '';
  const cpuColor = d.cpu > 80 ? '#f38ba8' : d.cpu > 50 ? '#f9e2af' : '#a6e3a1';
  const memColor = d.mem > 80 ? '#f38ba8' : d.mem > 50 ? '#f9e2af' : '#a6e3a1';
  return `<div class="srv-card-bars">
    <div class="srv-mini-bar">C <div class="srv-mini-bar-track"><div class="srv-mini-bar-fill" style="width:${d.cpu}%;background:${cpuColor}"></div></div>${d.cpu}%</div>
    <div class="srv-mini-bar">M <div class="srv-mini-bar-track"><div class="srv-mini-bar-fill" style="width:${d.mem}%;background:${memColor}"></div></div>${d.mem}%</div>
  </div>`;
}

function renderTabBar() {
  const bar = document.getElementById('tab-bar');
  if (!bar) return;
  bar.innerHTML = '';
  for (const id of Object.keys(state.sessions)) {
    const conn = state.connections.find(c => c.id === id);
    if (!conn) continue;
    const type = conn.type || 'ssh';
    const cfg = CONN_TYPES[type] || CONN_TYPES.ssh;
    const tab = document.createElement('div');
    tab.className = 'tab' + (state.activeSessionId === id ? ' active' : '');
    tab.innerHTML = `
      <div class="tab-dot" style="background:${conn.color || '#89b4fa'}"></div>
      <span class="tab-name">${escapeHtml(conn.name)}</span>
      <span class="tab-type">${cfg.label}</span>
      <button class="tab-close" onclick="event.stopPropagation(); App.closeSession('${id}')">${icon('close',10)}</button>`;
    tab.addEventListener('click', () => App.switchToSession(id));
    bar.appendChild(tab);
  }
}

function renderSnippets() {
  const list = document.getElementById('snippet-list');
  if (!list || typeof SNIPPETS === 'undefined') return;
  list.innerHTML = '';

  const filtered = state.snippetFilter
    ? SNIPPETS.filter(s => s.label.toLowerCase().includes(state.snippetFilter) || s.cmd.toLowerCase().includes(state.snippetFilter) || s.desc.toLowerCase().includes(state.snippetFilter))
    : SNIPPETS;

  const cats = [...new Set(filtered.map(s => s.cat))];
  for (const cat of cats) {
    const items = filtered.filter(s => s.cat === cat);
    const header = document.createElement('div');
    header.className = 'snippet-cat-header';
    header.innerHTML = `${icon(items[0].icon, 14)} ${cat} <span class="conn-group-count">${items.length}</span>`;
    list.appendChild(header);

    for (const s of items) {
      const item = document.createElement('div');
      item.className = 'snippet-item';
      item.innerHTML = `
        <div class="snippet-item-info"><div class="snippet-item-label">${escapeHtml(s.label)}</div><div class="snippet-item-desc">${escapeHtml(s.desc)}</div></div>
        <button class="snippet-run-btn" title="执行">${icon('play',14)}</button>`;
      item.querySelector('.snippet-run-btn').addEventListener('click', e => { e.stopPropagation(); App.execSnippet(s.cmd); });
      item.addEventListener('click', () => navigator.clipboard.writeText(s.cmd).then(() => showToast('已复制命令', 'success')));
      list.appendChild(item);
    }
  }
}

function renderAIChat() {
  const chat = document.getElementById('ai-chat');
  chat.innerHTML = '';

  for (const msg of state.aiMessages) {
    const div = document.createElement('div');
    div.className = 'ai-msg';

    if (msg.role === 'user') {
      div.innerHTML = `
        <div class="ai-msg-header user">${icon('user',14)} 你</div>
        <div class="ai-msg-body">${escapeHtml(msg.content)}</div>`;
    } else if (msg.role === 'assistant') {
      let body = '';
      if (msg.content) body = renderMarkdown(msg.content);
      if (msg.tool_calls) {
        for (const call of msg.tool_calls) {
          let args;
          try { args = JSON.parse(call.function.arguments); } catch { args = { command: call.function.arguments }; }
          body += `<div class="ai-tool-call"><div class="ai-tool-label">${icon('terminal',12)} 执行命令</div><pre><code>${escapeHtml(args.command)}</code></pre></div>`;
        }
      }
      if (!body) continue;
      div.innerHTML = `
        <div class="ai-msg-header assistant">${icon('brain',14)} AI 助手</div>
        <div class="ai-msg-body">${body}</div>`;
    } else if (msg.role === 'tool') {
      div.innerHTML = `
        <div class="ai-msg-header tool">${icon('terminal',12)} 命令输出 <code>${escapeHtml(msg._command || '')}</code></div>
        <div class="ai-msg-body"><pre class="ai-tool-output"><code>${escapeHtml(msg.content)}</code></pre></div>`;
    } else {
      continue;
    }

    chat.appendChild(div);
  }

  // Add copy/exec buttons to code blocks (skip tool output blocks)
  chat.querySelectorAll('.ai-msg-body pre:not(.ai-tool-output)').forEach(pre => {
    const code = pre.querySelector('code')?.textContent || pre.textContent;
    const btnGroup = document.createElement('div');
    btnGroup.style.cssText = 'position:absolute;top:4px;right:4px;display:flex;gap:4px';
    btnGroup.innerHTML = `<button class="ai-copy-btn">复制</button><button class="ai-exec-btn">执行</button>`;
    btnGroup.querySelector('.ai-copy-btn').addEventListener('click', () => { navigator.clipboard.writeText(code); showToast('已复制', 'success'); });
    btnGroup.querySelector('.ai-exec-btn').addEventListener('click', () => App.execAICommand(code.trim()));
    pre.style.position = 'relative';
    pre.appendChild(btnGroup);
  });

  chat.scrollTop = chat.scrollHeight;
}

// Simple markdown renderer
function renderMarkdown(text) {
  let html = escapeHtml(text);
  // Code blocks
  html = html.replace(/```(\w*)\n([\s\S]*?)```/g, '<pre><code>$2</code></pre>');
  // Inline code
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
  // Bold
  html = html.replace(/\*\*(.+?)\*\*/g, '<strong style="color:var(--text)">$1</strong>');
  // Lists
  html = html.replace(/^- (.+)$/gm, '• $1');
  return html;
}

// ── Context Menu ─────────────────────────────────────────────────────────────

function showCtxMenu(x, y, items) {
  removeCtxMenu();
  const menu = document.createElement('div');
  menu.className = 'ctx-menu';
  menu.style.left = x + 'px';
  menu.style.top = y + 'px';
  for (const item of items) {
    const el = document.createElement('div');
    el.className = 'ctx-item' + (item.danger ? ' danger' : '');
    el.innerHTML = item.label;
    el.addEventListener('click', () => { removeCtxMenu(); item.action(); });
    menu.appendChild(el);
  }
  document.body.appendChild(menu);
  const rect = menu.getBoundingClientRect();
  if (rect.right > window.innerWidth) menu.style.left = (window.innerWidth - rect.width - 8) + 'px';
  if (rect.bottom > window.innerHeight) menu.style.top = (window.innerHeight - rect.height - 8) + 'px';
  setTimeout(() => document.addEventListener('click', removeCtxMenu, { once: true }), 10);
}
function removeCtxMenu() { document.querySelectorAll('.ctx-menu').forEach(m => m.remove()); }

// ── Helpers ──────────────────────────────────────────────────────────────────

function escapeHtml(s) { const d = document.createElement('div'); d.textContent = s; return d.innerHTML; }
function formatSize(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
  if (bytes < 1073741824) return (bytes / 1048576).toFixed(1) + ' MB';
  return (bytes / 1073741824).toFixed(1) + ' GB';
}
function getFileIcon(name) {
  const ext = name.split('.').pop().toLowerCase();
  const codeExts = ['js','ts','py','sh','c','cpp','go','rs','java','rb','php','lua'];
  const configExts = ['json','yml','yaml','conf','ini','toml','xml','env'];
  const imageExts = ['jpg','jpeg','png','gif','svg','bmp','webp','ico'];
  const archiveExts = ['zip','tar','gz','bz2','xz','7z','rar'];
  const keyExts = ['key','pem','ppk','pub','crt','cer'];
  if (codeExts.includes(ext)) return icon('fileCode', 14);
  if (configExts.includes(ext)) return icon('gear', 14);
  if (imageExts.includes(ext)) return icon('fileImage', 14);
  if (archiveExts.includes(ext)) return icon('fileArchive', 14);
  if (keyExts.includes(ext)) return icon('fileKey', 14);
  return icon('fileText', 14);
}
let toastTimer;
function showToast(msg, type) {
  const toast = document.getElementById('toast');
  toast.textContent = msg;
  toast.className = 'toast' + (type ? ' ' + type : '');
  toast.style.display = 'block';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.style.display = 'none'; }, 3000);
}

function showInputDialog(title, placeholder, defaultValue, onConfirm) {
  const overlay = document.createElement('div');
  overlay.className = 'input-dialog-overlay';
  overlay.innerHTML = `<div class="input-dialog">
    <div class="input-dialog-title">${title}</div>
    <input class="input-dialog-input" type="text" placeholder="${placeholder}" value="${escapeHtml(defaultValue || '')}">
    <div class="input-dialog-btns">
      <button class="input-dialog-btn cancel">取消</button>
      <button class="input-dialog-btn confirm">确定</button>
    </div>
  </div>`;
  document.body.appendChild(overlay);
  const inp = overlay.querySelector('.input-dialog-input');
  inp.focus(); inp.select();
  const close = () => overlay.remove();
  overlay.querySelector('.cancel').addEventListener('click', close);
  overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
  const submit = () => { const v = inp.value.trim(); close(); if (v) onConfirm(v); };
  overlay.querySelector('.confirm').addEventListener('click', submit);
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') submit(); if (e.key === 'Escape') close(); });
}

// ── Sidebar Resize ───────────────────────────────────────────────────────────

(function initResize() {
  const handle = document.getElementById('resize-handle');
  const sidebar = document.getElementById('sidebar');
  let startX, startW;
  handle.addEventListener('mousedown', e => {
    startX = e.clientX; startW = sidebar.offsetWidth;
    handle.classList.add('active');
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
    e.preventDefault();
  });
  function onMove(e) {
    sidebar.style.width = Math.max(200, Math.min(420, startW + (e.clientX - startX))) + 'px';
    if (state.activeSessionId && state.sessions[state.activeSessionId]) state.sessions[state.activeSessionId].fitAddon.fit();
  }
  function onUp() { handle.classList.remove('active'); document.removeEventListener('mousemove', onMove); document.removeEventListener('mouseup', onUp); }
})();

// ── Keyboard Shortcuts ───────────────────────────────────────────────────────

document.addEventListener('keydown', e => {
  if (e.ctrlKey && e.key === 'n') { e.preventDefault(); App.showAddDialog(); }
  if (e.ctrlKey && e.key === 'w') { e.preventDefault(); if (state.activeSessionId) App.closeSession(state.activeSessionId); }
  if (e.ctrlKey && e.key === 'i') { e.preventDefault(); App.switchPanel('ai'); document.getElementById('ai-input')?.focus(); }
  if (e.ctrlKey && e.key === 'b') { e.preventDefault(); App.showBatchDialog(); }
  if (e.ctrlKey && e.key === 'k') { e.preventDefault(); cmdPalette.open(); }
  if (e.ctrlKey && e.shiftKey && e.key === 'P') { e.preventDefault(); cmdPalette.open(); }
  if (e.ctrlKey && e.key === 'r') { e.preventDefault(); App.reconnect(); }
  if (e.key === 'F11') { e.preventDefault(); api.maximize(); }
  if (e.ctrlKey && e.key === 'Tab') {
    e.preventDefault();
    const ids = Object.keys(state.sessions);
    if (ids.length < 2) return;
    App.switchToSession(ids[(ids.indexOf(state.activeSessionId) + 1) % ids.length]);
  }
});

// ── Command Palette ──────────────────────────────────────────────────────────

const cmdPalette = {
  _activeIdx: 0,
  _items: [],

  open() {
    const overlay = document.getElementById('cmd-palette-overlay');
    overlay.style.display = 'flex';
    const input = document.getElementById('cmd-palette-input');
    input.value = '';
    input.focus();
    this._activeIdx = 0;
    this.render('');
  },

  close() {
    document.getElementById('cmd-palette-overlay').style.display = 'none';
  },

  getItems(query) {
    const q = query.toLowerCase();
    const items = [];

    // Actions
    const actions = [
      { title: '新建连接',         desc: 'Ctrl+N',  icon: 'plus',     action: () => App.showAddDialog() },
      { title: 'AI 助手',          desc: 'Ctrl+I',  icon: 'brain',    action: () => { App.switchPanel('ai'); document.getElementById('ai-input')?.focus(); } },
      { title: '批量执行',         desc: 'Ctrl+B',  icon: 'batch',    action: () => App.showBatchDialog() },
      { title: '命令片段',         desc: '',         icon: 'code',     action: () => App.switchPanel('snippets') },
      { title: 'Docker 管理',      desc: '',         icon: 'docker',   action: () => App.switchPanel('docker') },
      { title: 'AI 智能巡检',      desc: '',         icon: 'shield',   action: () => App.aiInspection() },
      { title: '拍摄快照',           desc: '',         icon: 'camera',   action: () => App.serverSnapshot() },
      { title: '快照管理与对比',     desc: '',         icon: 'camera',   action: () => App.showSnapshotCompare() },
      { title: '批量脚本部署',      desc: '',         icon: 'code',     action: () => App.batchDeploy() },
      { title: '智能告警设置',      desc: '',         icon: 'alert',    action: () => App.setupAlerts() },
      { title: 'SOCKS 代理',       desc: '',         icon: 'globe',    action: () => App.startSocksProxy() },
      { title: '导出配置',          desc: '',         icon: 'download', action: () => App.exportConfig() },
      { title: '导入配置',          desc: '',         icon: 'upload',   action: () => App.importConfig() },
      { title: '广播模式',          desc: '',         icon: 'send',     action: () => App.toggleBroadcast() },
      { title: '详细监控',          desc: '',         icon: 'monitor',  action: () => { if (state.activeSessionId) App.showDetailDashboard(state.activeSessionId); } },
      { title: '设置',              desc: '',         icon: 'gear',     action: () => App.switchPanel('settings') },
    ];
    for (const a of actions) {
      if (!q || a.title.toLowerCase().includes(q)) items.push({ ...a, group: '操作' });
    }

    // Connections
    for (const conn of state.connections) {
      const type = conn.type || 'ssh';
      const cfg = CONN_TYPES[type] || CONN_TYPES.ssh;
      const hostLine = type === 'local' ? '本地终端' : (conn.host || '') + ':' + (conn.port || cfg.port);
      const searchStr = (conn.name + ' ' + hostLine + ' ' + cfg.label).toLowerCase();
      if (!q || searchStr.includes(q)) {
        items.push({
          title: conn.name,
          desc: hostLine,
          icon: cfg.icon,
          badge: cfg.label,
          group: '连接',
          action: () => App.connect(conn.id),
        });
      }
    }

    // Snippets
    if (typeof SNIPPETS !== 'undefined') {
      for (const s of SNIPPETS) {
        const searchStr = (s.label + ' ' + s.cmd + ' ' + s.desc).toLowerCase();
        if (q && searchStr.includes(q)) {
          items.push({
            title: s.label,
            desc: s.cmd,
            icon: s.icon || 'terminal',
            badge: s.cat,
            group: '命令片段',
            action: () => { App.execSnippet(s.cmd); },
          });
        }
      }
    }

    return items;
  },

  render(query) {
    const results = document.getElementById('cmd-palette-results');
    this._items = this.getItems(query);

    if (this._items.length === 0) {
      results.innerHTML = '<div class="cmd-palette-empty">没有匹配的结果</div>';
      return;
    }

    if (this._activeIdx >= this._items.length) this._activeIdx = 0;

    let html = '';
    let lastGroup = '';
    this._items.forEach((item, i) => {
      if (item.group !== lastGroup) {
        lastGroup = item.group;
        html += `<div class="cmd-palette-group">${escapeHtml(item.group)}</div>`;
      }
      html += `<div class="cmd-palette-item${i === this._activeIdx ? ' active' : ''}" data-idx="${i}">
        <div class="cmd-icon">${icon(item.icon, 16)}</div>
        <div class="cmd-palette-item-info">
          <div class="cmd-palette-item-title">${escapeHtml(item.title)}</div>
          ${item.desc ? `<div class="cmd-palette-item-desc">${escapeHtml(item.desc)}</div>` : ''}
        </div>
        ${item.badge ? `<span class="cmd-palette-item-badge">${escapeHtml(item.badge)}</span>` : ''}
      </div>`;
    });
    results.innerHTML = html;

    // Click handlers
    results.querySelectorAll('.cmd-palette-item').forEach(el => {
      el.addEventListener('click', () => {
        const idx = parseInt(el.dataset.idx);
        this.execute(idx);
      });
    });
  },

  execute(idx) {
    const item = this._items[idx];
    if (item?.action) { this.close(); item.action(); }
  },

  navigate(dir) {
    if (this._items.length === 0) return;
    this._activeIdx = (this._activeIdx + dir + this._items.length) % this._items.length;
    const results = document.getElementById('cmd-palette-results');
    results.querySelectorAll('.cmd-palette-item').forEach((el, i) => {
      el.classList.toggle('active', i === this._activeIdx);
    });
    results.querySelector('.cmd-palette-item.active')?.scrollIntoView({ block: 'nearest' });
  },
};

// Palette event listeners
document.getElementById('cmd-palette-input')?.addEventListener('input', e => {
  cmdPalette._activeIdx = 0;
  cmdPalette.render(e.target.value);
});

document.getElementById('cmd-palette-input')?.addEventListener('keydown', e => {
  if (e.key === 'Escape') { cmdPalette.close(); e.preventDefault(); }
  else if (e.key === 'ArrowDown') { cmdPalette.navigate(1); e.preventDefault(); }
  else if (e.key === 'ArrowUp') { cmdPalette.navigate(-1); e.preventDefault(); }
  else if (e.key === 'Enter') { cmdPalette.execute(cmdPalette._activeIdx); e.preventDefault(); }
});

document.getElementById('cmd-palette-overlay')?.addEventListener('click', e => {
  if (e.target.id === 'cmd-palette-overlay') cmdPalette.close();
});
