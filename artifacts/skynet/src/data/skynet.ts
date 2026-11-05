export type Agent = { id: string; name: string; description: string; detail: string; tone: string; status: 'Готов' | 'Выполняет задачу' };
export type ChatMessage = { id: string; role: 'user' | 'assistant'; text: string; time: string; status?: 'success' | 'error' | 'cancelled' | 'pending'; model?: string };
export type Conversation = { id: string; title: string; createdAt: string; updatedAt: string; lastMessage: string; messages: ChatMessage[] };
export type SkynetModel = { id: string; name: string; provider: string; type: string; status: string; context: string };
export type MemoryEntry = { id: string; category: 'Контекст разговора' | 'Пользовательские предпочтения' | 'Проекты' | 'Факты' | 'Системные настройки'; title: string; text: string; updated: string };
export type StoredFile = { id: string; name: string; type: string; size: string; date: string; content: string };
export type WorkspaceSettings = { name: string; timezone: string; model: string; memoryEnabled: boolean };
export type LogEntry = { timestamp: string; requestId: string; stage: string; message: string; metadata: Record<string, unknown> };
export type WorkspaceState = { conversations: Conversation[]; memory: MemoryEntry[]; files: StoredFile[]; settings: WorkspaceSettings; logs: LogEntry[] };
export const agents: Agent[] = [
  { id: 'research', name: 'Аналитик', description: 'Сравнивает информацию, разбирает аргументы и отмечает, какие факты требуют проверки. Веб-поиск пока не подключён.', detail: 'Анализ и сравнение', tone: 'Фиолетовый', status: 'Готов' },
  { id: 'coding', name: 'Программист', description: 'Пишет и проверяет код, помогает найти причину ошибки и объясняет решение.', detail: 'Разработка и ревью', tone: 'Бирюзовый', status: 'Готов' },
  { id: 'creative', name: 'Редактор', description: 'Готовит тексты, сценарии и идеи, улучшает структуру и формулировки.', detail: 'Тексты и идеи', tone: 'Розовый', status: 'Готов' },
  { id: 'automation', name: 'Планировщик', description: 'Разбивает цель на шаги и проектирует процессы. Выполнение во внешних сервисах не подключено.', detail: 'Планы и процессы', tone: 'Синий', status: 'Готов' },
  { id: 'reviewer', name: 'Проверяющий', description: 'Проверяет логические ошибки, противоречия и неподтверждённые утверждения. Не выполняет независимый запуск тестов.', detail: 'Проверка результата', tone: 'Бирюзовый', status: 'Готов' },
];
export const models: SkynetModel[] = [];
export const initialFiles: StoredFile[] = [];
export const initialMemory: MemoryEntry[] = [];
export const initialConversations: Conversation[] = [];
