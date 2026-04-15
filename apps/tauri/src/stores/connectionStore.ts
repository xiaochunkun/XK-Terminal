import { create } from 'zustand';
import { api, type ConnectionConfig, type Group } from '../lib/tauri';

interface ConnectionStore {
  connections: ConnectionConfig[];
  groups: Group[];
  loading: boolean;

  loadAll: () => Promise<void>;

  addConnection: (conn: ConnectionConfig, password?: string, jumpSecret?: string) => Promise<void>;
  updateConnection: (conn: ConnectionConfig, password?: string, jumpSecret?: string) => Promise<void>;
  removeConnection: (id: string) => Promise<void>;

  addGroup: (group: Group) => Promise<void>;
  updateGroup: (id: string, patch: Partial<Group>) => Promise<void>;
  removeGroup: (id: string) => Promise<void>;
  toggleGroupCollapse: (id: string) => void;
  reorderGroups: (fromId: string, targetId: string, position?: 'before' | 'after') => Promise<void>;


  moveConnectionToGroup: (connId: string, targetGroupId: string | null) => Promise<void>;

  getRecentConnections: (limit: number) => ConnectionConfig[];
}

export const useConnectionStore = create<ConnectionStore>((set, get) => ({
  connections: [],
  groups: [],
  loading: false,

  loadAll: async () => {
    set({ loading: true });
    try {
      const [connections, groups] = await Promise.all([
        api.getConnections(),
        api.getGroups(),
      ]);
      set({ connections, groups });
    } catch (err) {
      console.error('Failed to load connections:', err);
    } finally {
      set({ loading: false });
    }
  },

  addConnection: async (conn, password, jumpSecret) => {
    if (password) {
      await api.setSecret(conn.auth_ref, password);
    }
    if (jumpSecret && conn.jump_host?.auth_ref) {
      await api.setSecret(conn.jump_host.auth_ref, jumpSecret);
    }
    await api.saveConnection(conn);
    set((s) => ({ connections: [...s.connections, conn] }));
  },

  updateConnection: async (conn, password, jumpSecret) => {
    if (password) {
      await api.setSecret(conn.auth_ref, password);
    }
    if (jumpSecret && conn.jump_host?.auth_ref) {
      await api.setSecret(conn.jump_host.auth_ref, jumpSecret);
    }
    await api.saveConnection(conn);
    set((s) => ({
      connections: s.connections.map((c) => (c.id === conn.id ? conn : c)),
    }));
  },

  removeConnection: async (id) => {
    const conn = get().connections.find((c) => c.id === id);
    if (conn?.auth_ref) {
      await api.deleteSecret(conn.auth_ref).catch(() => {});
    }
    if (conn?.jump_host?.auth_ref) {
      await api.deleteSecret(conn.jump_host.auth_ref).catch(() => {});
    }
    await api.deleteConnection(id);
    set((s) => ({
      connections: s.connections.filter((c) => c.id !== id),
    }));
  },

  addGroup: async (group) => {
    const newGroups = [...get().groups, group];
    await api.saveGroups(newGroups);
    set({ groups: newGroups });
  },

  updateGroup: async (id, patch) => {
    const newGroups = get().groups.map((g) =>
      g.id === id ? { ...g, ...patch } : g,
    );
    await api.saveGroups(newGroups);
    set({ groups: newGroups });
  },

  removeGroup: async (id) => {
    const newGroups = get().groups.filter((g) => g.id !== id);
    await api.saveGroups(newGroups);
    // 将属于该分组的连接移到"未分组"
    const updatedConns = get().connections.map((c) =>
      c.group_id === id ? { ...c, group_id: null } : c,
    );
    for (const c of updatedConns) {
      if (c.group_id === null && get().connections.find((o) => o.id === c.id)?.group_id === id) {
        await api.saveConnection(c);
      }
    }
    set({ groups: newGroups, connections: updatedConns });
  },

  toggleGroupCollapse: (id) => {
    const newGroups = get().groups.map((g) =>
      g.id === id ? { ...g, collapsed: !g.collapsed } : g,
    );
    set({ groups: newGroups });
    // 异步持久化，不阻塞 UI
    api.saveGroups(newGroups).catch(() => {});
  },

  reorderGroups: async (fromId, targetId, position = 'before') => {
    if (fromId === targetId) return;

    const groups = [...get().groups];
    const fromIndex = groups.findIndex((group) => group.id === fromId);
    const targetIndex = groups.findIndex((group) => group.id === targetId);
    if (fromIndex === -1 || targetIndex === -1) return;

    const [movedGroup] = groups.splice(fromIndex, 1);
    const normalizedTargetIndex = groups.findIndex((group) => group.id === targetId);
    if (normalizedTargetIndex === -1) return;

    const insertIndex = position === 'after' ? normalizedTargetIndex + 1 : normalizedTargetIndex;
    groups.splice(insertIndex, 0, movedGroup);

    await api.saveGroups(groups);
    set({ groups });
  },


  moveConnectionToGroup: async (connId, targetGroupId) => {
    const conn = get().connections.find((c) => c.id === connId);
    if (!conn || conn.group_id === targetGroupId) return;
    const updated = { ...conn, group_id: targetGroupId };
    await api.saveConnection(updated);
    set((s) => ({
      connections: s.connections.map((c) => (c.id === connId ? updated : c)),
    }));
  },

  getRecentConnections: (limit) => {
    return [...get().connections]
      .sort((a, b) => b.updated_at - a.updated_at)
      .slice(0, limit);
  },
}));

