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

export const agents: Agent[] = [
  { id: 'director', name: 'AI Director', description: 'Оркестрирует задачи и подбирает лучший путь к результату.', detail: 'Планирование и маршрутизация', tone: 'Синий', status: 'Готов' },
  { id: 'research', name: 'Research Agent', description: 'Находит, сравнивает и собирает факты в ясный бриф.', detail: 'Исследования и источники', tone: 'Фиолетовый', status: 'Готов' },
  { id: 'coding', name: 'Coding Agent', description: 'Проектирует решения, пишет код и помогает разбирать ошибки.', detail: 'Разработка и ревью', tone: 'Бирюзовый', status: 'Готов' },
  { id: 'analyst', name: 'Analyst Agent', description: 'Превращает разрозненные данные в выводы и следующие шаги.', detail: 'Аналитика и отчёты', tone: 'Янтарный', status: 'Готов' },
  { id: 'creative', name: 'Creative Agent', description: 'Развивает концепции, тексты и визуальные направления.', detail: 'Идеи и контент', tone: 'Розовый', status: 'Готов' },
];

export const models = [
  { provider: 'OpenAI', mark: 'O', color: 'bg-emerald-400/15 text-emerald-300', models: ['GPT-4o', 'GPT-4.1 mini', 'o3-mini'] },
  { provider: 'Anthropic', mark: 'A', color: 'bg-amber-400/15 text-amber-300', models: ['Claude 3.7 Sonnet', 'Claude 3.5 Haiku'] },
  { provider: 'Google', mark: 'G', color: 'bg-sky-400/15 text-sky-300', models: ['Gemini 2.0 Flash', 'Gemini 1.5 Pro'] },
  { provider: 'xAI', mark: 'X', color: 'bg-violet-400/15 text-violet-300', models: ['Grok 3', 'Grok 3 Mini'] },
];

export const initialFiles = [
  { id: 'f1', name: 'Стратегия продукта.pdf', type: 'PDF', size: '2,4 МБ', date: 'Сегодня, 10:42' },
  { id: 'f2', name: 'Бриф команды.docx', type: 'DOCX', size: '184 КБ', date: 'Вчера, 16:08' },
  { id: 'f3', name: 'Метрики за апрель.xlsx', type: 'XLSX', size: '1,1 МБ', date: '18 апреля 2025' },
  { id: 'f4', name: 'Визуальное направление.fig', type: 'FIG', size: '8,7 МБ', date: '12 апреля 2025' },
];

export const initialMemory = [
  { id: 'm1', category: 'Профиль', title: 'Работаю продуктовым дизайнером', text: 'Предпочитаю конкретные рекомендации и визуально ясные структуры.', updated: 'Обновлено сегодня' },
  { id: 'm2', category: 'Предпочтения', title: 'Короткие ответы по умолчанию', text: 'Подробности нужны, когда задача требует глубокого погружения.', updated: 'Обновлено 2 дня назад' },
  { id: 'm3', category: 'Проекты', title: 'Проект SKYNET', text: 'Личный AI-центр для задач, исследований и управления контекстом.', updated: 'Обновлено 5 дней назад' },
  { id: 'm4', category: 'Факты', title: 'Часовой пояс — Москва', text: 'Все даты и напоминания показывать в часовом поясе Europe/Moscow.', updated: 'Обновлено 1 неделю назад' },
];