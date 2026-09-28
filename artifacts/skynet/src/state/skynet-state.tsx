import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { initialConversations, initialFiles, initialMemory, type ChatMessage, type Conversation, type MemoryEntry } from '@/data/skynet';

type SkynetState = {
  conversations: Conversation[];
  activeConversationId: string;
  activeConversation: Conversation;
  model: string;
  mode: string;
  files: typeof initialFiles;
  memory: MemoryEntry[];
  setModel: (model: string) => void;
  setMode: (mode: string) => void;
  selectConversation: (id: string) => void;
  createConversation: () => string;
  addMessage: (conversationId: string, message: ChatMessage) => void;
  updateMessage: (conversationId: string, message: ChatMessage) => void;
  addFile: (file: (typeof initialFiles)[number]) => void;
  removeFile: (id: string) => void;
  addMemory: (entry: MemoryEntry) => void;
  removeMemory: (id: string) => void;
};

const SkynetStateContext = createContext<SkynetState | null>(null);
let conversationSequence = 0;

export function SkynetStateProvider({ children }: { children: ReactNode }) {
  const [conversations, setConversations] = useState(initialConversations);
  const [activeConversationId, setActiveConversationId] = useState(initialConversations[0].id);
  const [model, setModel] = useState('Auto');
  const [mode, setMode] = useState('Обычный');
  const [files, setFiles] = useState(initialFiles);
  const [memory, setMemory] = useState(initialMemory);

  const activeConversation = conversations.find((conversation) => conversation.id === activeConversationId) ?? conversations[0];

  const value = useMemo<SkynetState>(() => ({
    conversations,
    activeConversationId,
    activeConversation,
    model,
    mode,
    files,
    memory,
    setModel,
    setMode,
    selectConversation: (id) => setActiveConversationId(id),
    createConversation: () => {
      conversationSequence += 1;
      const id = `conversation-${Date.now()}-${conversationSequence}`;
      const next: Conversation = {
        id,
        title: 'Без названия',
        createdAt: 'Только что',
        updatedAt: 'только что',
        lastMessage: 'Пока сообщений нет',
        messages: [],
      };
      setConversations((current) => [next, ...current]);
      setActiveConversationId(id);
      return id;
    },
    addMessage: (conversationId, message) => {
      setConversations((current) => current.map((conversation) => {
        if (conversation.id !== conversationId) return conversation;
        const messages = [...conversation.messages, message];
        return {
          ...conversation,
          updatedAt: message.time,
          lastMessage: message.text || 'Обработка сообщения…',
          messages,
        };
      }));
    },
    updateMessage: (conversationId, message) => {
      setConversations((current) => current.map((conversation) => {
        if (conversation.id !== conversationId) return conversation;
        const messages = conversation.messages.map((item) => item.id === message.id ? message : item);
        return { ...conversation, updatedAt: message.time, lastMessage: message.text || 'Обработка сообщения…', messages };
      }));
    },
    addFile: (file) => setFiles((current) => [file, ...current]),
    removeFile: (id) => setFiles((current) => current.filter((file) => file.id !== id)),
    addMemory: (entry) => setMemory((current) => [entry, ...current]),
    removeMemory: (id) => setMemory((current) => current.filter((entry) => entry.id !== id)),
  }), [activeConversation, activeConversationId, conversations, files, memory, mode, model]);

  return <SkynetStateContext.Provider value={value}>{children}</SkynetStateContext.Provider>;
}

export function useSkynetState() {
  const state = useContext(SkynetStateContext);
  if (!state) throw new Error('useSkynetState must be used inside SkynetStateProvider');
  return state;
}
