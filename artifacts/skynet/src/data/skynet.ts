export type Agent = {
  id: string;
  name: string;
  description: string;
  detail: string;
  tone: string;
  status: 'Готов' | 'Выполняет задачу';
};

export type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  time: string;
};

export type Conversation = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  lastMessage: string;
  messages: ChatMessage[];
};

export type SkynetModel = {
  id: string;
  name: string;
  provider: string;
  type: string;
  status: string;
  context: string;
};

export const agents: Agent[] = [
  { id: 'research', name: 'Research Agent', description: 'Находит, сравнивает и собирает факты в ясный бриф.', detail: 'Исследования и источники', tone: 'Фиолетовый', status: 'Готов' },
  { id: 'coding', name: 'Coding Agent', description: 'Проектирует решения, пишет код и помогает разбирать ошибки.', detail: 'Разработка и ревью', tone: 'Бирюзовый', status: 'Готов' },
  { id: 'creative', name: 'Creative Agent', description: 'Развивает концепции, тексты и визуальные направления.', detail: 'Идеи и контент', tone: 'Розовый', status: 'Готов' },
  { id: 'automation', name: 'Automation Agent', description: 'Собирает повторяемые действия в понятный сценарий.', detail: 'Сценарии и автоматизация', tone: 'Синий', status: 'Готов' },
];

export const models: SkynetModel[] = [
  { id: 'auto', name: 'Auto', provider: 'SKYNET Router', type: 'Маршрутизатор', status: 'Доступна', context: 'Динамический' },
  { id: 'demo', name: 'Demo Model', provider: 'SKYNET Demo', type: 'Демонстрационная', status: 'Локальная', context: '128K токенов' },
];

export const initialFiles = [
  { id: 'f1', name: 'Стратегия продукта.pdf', type: 'PDF', size: '2,4 МБ', date: 'Сегодня, 10:42' },
  { id: 'f2', name: 'Бриф команды.docx', type: 'DOCX', size: '184 КБ', date: 'Вчера, 16:08' },
  { id: 'f3', name: 'Метрики за апрель.xlsx', type: 'XLSX', size: '1,1 МБ', date: '18 апреля 2025' },
  { id: 'f4', name: 'Визуальное направление.fig', type: 'FIG', size: '8,7 МБ', date: '12 апреля 2025' },
];

export type MemoryEntry = {
  id: string;
  category: 'Контекст разговора' | 'Пользовательские предпочтения' | 'Проекты' | 'Факты' | 'Системные настройки';
  title: string;
  text: string;
  updated: string;
};

export const initialMemory: MemoryEntry[] = [
  { id: 'm1', category: 'Контекст разговора', title: 'Текущий фокус — SKYNET', text: 'Собираем локальный интерфейс AI-центра без внешних подключений.', updated: 'Обновлено сегодня' },
  { id: 'm2', category: 'Пользовательские предпочтения', title: 'Короткие ответы по умолчанию', text: 'Подробности нужны, когда задача требует глубокого погружения.', updated: 'Обновлено 2 дня назад' },
  { id: 'm3', category: 'Проекты', title: 'Проект SKYNET', text: 'Личный AI-центр для задач, исследований и управления контекстом.', updated: 'Обновлено 5 дней назад' },
  { id: 'm4', category: 'Факты', title: 'Часовой пояс — Екатеринбург', text: 'Даты и напоминания показывать в часовом поясе Asia/Yekaterinburg.', updated: 'Обновлено 1 неделю назад' },
  { id: 'm5', category: 'Системные настройки', title: 'Внешние API отключены', text: 'До отдельной команды пользователя не подключать реальные модели и сервисы.', updated: 'Обновлено сегодня' },
];

export const initialConversations: Conversation[] = [
  {
    id: 'conversation-demo',
    title: 'Идеи для продукта',
    createdAt: 'Сегодня, 10:41',
    updatedAt: '10:41',
    lastMessage: 'У меня есть доступ к вашему рабочему контексту SKYNET.',
    messages: [
      { id: 'welcome', role: 'assistant', text: 'Я на связи. Чем займёмся?', time: '10:41' },
      { id: 'context', role: 'assistant', text: 'У меня есть доступ к вашему рабочему контексту SKYNET. Можно начать с задачи, идеи или вопроса.', time: '10:41' },
    ],
  },
];