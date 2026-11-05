import { createContext, useCallback, useContext, useEffect, useMemo, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import type { WorkspaceState, SkynetModel } from '@/data/skynet';
import { api } from '@/services/api';
export type AppState = WorkspaceState & { models: SkynetModel[]; providerConfigured: boolean; authMode: string };
type SkynetState = {
  data: AppState; setData: Dispatch<SetStateAction<AppState | undefined>>;
  activeConversationId: string; selectConversation: (id: string) => void;
  createConversation: () => Promise<string>; reload: () => Promise<void>;
  mutate: (path: string, method: string, body?: unknown) => Promise<void>;
  model: string; setModel: (value: string) => void; mode: string; setMode: (value: string) => void;
  agent: string; setAgent: (value: string) => void; busy: boolean; setBusy: (value: boolean) => void;
};
const Context = createContext<SkynetState | null>(null);
export function SkynetStateProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<AppState>();
  const [activeConversationId, selectConversation] = useState('');
  const [model, setModel] = useState('Auto');
  const [mode, setMode] = useState('Обычный');
  const [agent, setAgent] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const reload = useCallback(async () => {
    const next = await api<AppState>('/state'); setData(next);
    selectConversation(current => next.conversations.some(c => c.id === current) ? current : next.conversations[0]?.id || ''); setError('');
  }, []);
  useEffect(() => { void api<AppState>('/state').then(next => { setData(next); setModel(next.settings.model); selectConversation(next.conversations[0]?.id || ''); }).catch(e => setError(e.message)); }, []);
  const createConversation = useCallback(async () => { const { id } = await api<{ id: string }>('/conversations', { method: 'POST' }); await reload(); selectConversation(id); return id; }, [reload]);
  const mutate = useCallback(async (path: string, method: string, body?: unknown) => {
    await api(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); await reload();
  }, [reload]);
  const value = useMemo(() => data ? { data, setData, activeConversationId, selectConversation, createConversation, reload, mutate, model, setModel, mode, setMode, agent, setAgent, busy, setBusy } : null, [data, activeConversationId, createConversation, reload, mutate, model, mode, agent, busy]);
  if (!value) return <div className="grid min-h-dvh place-items-center p-6"><div><p>{error || 'Загрузка рабочего пространства…'}</p>{error && <button className="mt-4 text-primary" onClick={() => void reload().catch(e => setError(e.message))}>Повторить</button>}</div></div>;
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useSkynetState() { const context = useContext(Context); if (!context) throw new Error('Рабочее пространство не загружено.'); return context; }
