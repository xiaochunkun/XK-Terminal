import { create } from 'zustand';

export interface AiToolApprovalRequest {
  id: string;
  sessionId: string;
  sessionName: string;
  command: string;
  reason: string;
  matchedPattern?: string;
}

interface AiPermissionStore {
  request: AiToolApprovalRequest | null;
  openRequest: (request: AiToolApprovalRequest) => Promise<boolean>;
  approve: () => void;
  reject: () => void;
}

let pendingResolver: ((approved: boolean) => void) | null = null;

export const useAiPermissionStore = create<AiPermissionStore>((set) => ({
  request: null,

  openRequest: async (request) => {
    if (pendingResolver) {
      pendingResolver(false);
      pendingResolver = null;
    }

    set({ request });

    return new Promise<boolean>((resolve) => {
      pendingResolver = (approved) => {
        pendingResolver = null;
        set({ request: null });
        resolve(approved);
      };
    });
  },

  approve: () => {
    pendingResolver?.(true);
  },

  reject: () => {
    pendingResolver?.(false);
  },
}));
