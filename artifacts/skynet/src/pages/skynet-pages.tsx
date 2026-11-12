import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Bot, BrainCircuit, Calculator, Check, Clock3, Download, FileText, FolderOpen, Paperclip, Plus, RefreshCw, Send, Square, Trash2, Upload } from 'lucide-react';
import { Link, useLocation } from 'wouter';
import { TelegramSettings } from '@/components/telegram-settings';
import { SectionIntro } from '@/components/skynet-shell';
import { agents, type ChatMessage, type MemoryEntry } from '@/data/skynet';
import { chatService } from '@/services/chat-service';
import { api } from '@/services/api';
import { useSkynetState } from '@/state/skynet-state';

const panel = 'rounded-2xl border border-border/75 bg-card/75';
const inputClass = 'w-full rounded-xl border border-border/80 bg-secondary/45 px-3.5 py-2.5 text-sm outline-none placeholder:text-muted-foreground/65 focus:border-primary/60 focus:ring-2 focus:ring-primary/10';
const button = 'inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-secondary/60 px-3.5 py-2.5 text-xs font-semibold hover:border-primary/50 disabled:cursor-not-allowed disabled:opacity-40';
const primaryButton = button + ' border-primary/30 bg-primary text-primary-foreground';
const errorText = (e: unknown) => e instanceof Error ? e.message : 'Не удалось выполнить действие.';
function Notice({ text }: { text: string }) { return text ? <p role="alert" className="my-3 rounded-xl border border-amber-400/25 bg-amber-400/5 p-3 text-sm text-amber-200">{text}</p> : null; }
function Empty({ title, text }: { title: string; text: string }) { return <div className="rounded-2xl border border-dashed border-border p-8 text-center"><FolderOpen className="mx-auto mb-3 size-6 text-primary" /><h3 className="font-semibold">{title}</h3><p className="mt-2 text-sm text-muted-foreground">{text}</p></div>; }
function download(name: string, text: string, type = 'text/plain;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = name; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function formatDate(value: string, timezone: string) {
  return new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'short', timeZone: timezone }).format(new Date(value));
}

export function ChatPage() {
  const { data, setData, activeConversationId, selectConversation, createConversation, mutate, reload, model, setModel, mode, setMode, agent, setAgent, busy, setBusy } = useSkynetState();
  const conversation = data.conversations.find(c => c.id === activeConversationId);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [fileIds, setFileIds] = useState<string[]>([]);
  const [showFiles, setShowFiles] = useState(false);
  const [review, setReview] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, [conversation?.messages.at(-1)?.text]);
  const updateMessages = (id: string, change: (messages: ChatMessage[]) => ChatMessage[]) => setData(current => current && ({ ...current, conversations: current.conversations.map(c => c.id === id ? { ...c, messages: change(c.messages) } : c) }));
  const send = async () => {
    const text = draft.trim();
    if (!text || controller.current || busy) return;
    const abort = new AbortController(); controller.current = abort; setBusy(true); setError('');
    let id = activeConversationId;
    let answerId = '';
    try {
      if (!id) id = await createConversation();
      if (abort.signal.aborted) return;
      for await (const event of chatService.streamResponse({ conversationId: id, text, model, mode, agent, fileIds, review: mode === 'Агент' && !!agent && agent !== 'reviewer' && review }, abort.signal)) {
        if (event.type === 'start') {
          answerId = event.answerId; setDraft('');
          updateMessages(id, messages => [...messages, event.user, { id: answerId, role: 'assistant', text: '', time: new Date().toISOString(), status: 'pending' }]);
        } else if (event.type === 'delta') updateMessages(id, messages => messages.map(m => m.id === answerId ? { ...m, text: event.text } : m));
        else if (event.type === 'error' || event.type === 'review-error') setError(event.error);
        else if (event.type === 'done') updateMessages(id, messages => messages.map(m => m.id === answerId ? event.message : m));
      }
    } catch (e) {
      setError(abort.signal.aborted ? 'Ответ остановлен. Полученная часть сохранится в разговоре.' : errorText(e));
    } finally {
      controller.current = null; setBusy(false);
      if (abort.signal.aborted) await new Promise(resolve => setTimeout(resolve, 250));
      await reload().catch(e => setError(errorText(e)));
    }
  };
  const action = async (run: () => Promise<unknown>) => { setError(''); try { await run(); } catch (e) { setError(errorText(e)); } };
  return <div className="animate-rise">
    <SectionIntro title={'Здравствуйте, ' + data.settings.name} text="Задайте вопрос, приложите материалы или выберите специализацию помощника." action={<button disabled={busy} className={button} onClick={() => void action(createConversation)}><Plus className="size-4" />Новый чат</button>} />
    {!data.providerConfigured && <Notice text="Для ответов добавьте ZAI_API_KEY в секреты приложения Amvera. История, память и локальные инструменты уже доступны." />}
    <Notice text={error} />
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_260px]">
      <section className={panel + ' flex min-h-[560px] flex-col overflow-hidden'}>
        <div className="flex items-center gap-2 border-b border-border/65 p-4">
          <span className="min-w-0 flex-1 truncate text-sm font-medium">{conversation?.title || 'Новый разговор'}</span>
          <button className={button} disabled={busy} aria-label="Обновить разговор" onClick={() => void action(reload)}><RefreshCw className="size-4" /></button>
          {conversation && <button className={button} aria-label="Скачать разговор" onClick={() => download('skynet-chat.json', JSON.stringify(conversation, null, 2), 'application/json')}><Download className="size-4" /></button>}
        </div>
        <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-6 max-h-[65dvh]" aria-live="polite" aria-busy={busy}>
          {!conversation?.messages.length && <div className="py-14 text-center"><BrainCircuit className="mx-auto size-9 text-primary" /><h3 className="mt-4 font-display text-xl font-semibold">С чего начнём?</h3><p className="mt-2 text-sm text-muted-foreground">Объяснить сложное, написать код, разобрать текст или составить план.</p></div>}
          {conversation?.messages.map(message => <article key={message.id} className={'max-w-full rounded-2xl p-4 ' + (message.role === 'user' ? 'ml-6 border border-primary/20 bg-primary/10' : 'mr-2 border border-border/50 bg-secondary/25')}>
            <div className="mb-2 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground"><span className="font-semibold text-foreground">{message.role === 'user' ? data.settings.name : 'SKYNET'}</span><span>{formatDate(message.time, data.settings.timezone)}</span>{message.model && <span>{message.model}</span>}</div>
            <div className="whitespace-pre-wrap break-words text-sm leading-7">{message.text || (message.status === 'pending' ? 'Ожидание ответа Z.ai…' : 'Ответ пуст.')}</div>
            {message.status === 'error' && <p className="mt-2 text-xs text-amber-300">Ответ не завершён. Подробности — в журнале.</p>}
            {message.status === 'cancelled' && <p className="mt-2 text-xs text-amber-300">Ответ остановлен.</p>}
          </article>)}
          <div ref={bottom} />
        </div>
        <form className="border-t border-border/65 p-4" onSubmit={e => { e.preventDefault(); void send(); }}>
          <div className="mb-3 flex flex-wrap gap-2">
            <select aria-label="Модель" value={model} disabled={busy} onChange={e => setModel(e.target.value)} className={inputClass + ' !w-auto max-w-full'}>{data.models.map(m => <option key={m.id} value={m.id === 'auto' ? 'Auto' : m.id}>{m.name}</option>)}</select>
            <select aria-label="Режим" value={mode} disabled={busy} onChange={e => setMode(e.target.value)} className={inputClass + ' !w-auto'}>{['Обычный', 'Анализ', 'Агент'].map(m => <option key={m}>{m}</option>)}</select>
            {mode === 'Агент' && <select aria-label="Специализация" value={agent} disabled={busy} onChange={e => setAgent(e.target.value)} className={inputClass + ' !w-auto'}><option value="">Автовыбор</option>{agents.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select>}
            {mode === 'Агент' && agent && agent !== 'reviewer' && <label className="flex items-center gap-2 text-xs text-muted-foreground"><input type="checkbox" aria-label="Проверить ответ вторым агентом" checked={review} disabled={busy} onChange={e => setReview(e.target.checked)} />Проверка вторым агентом (дополнительный вызов модели)</label>}
            <button type="button" disabled={busy} className={button} onClick={() => setShowFiles(!showFiles)}><Paperclip className="size-4" />Файлы{fileIds.length ? ' (' + fileIds.length + ')' : ''}</button>
          </div>
          {showFiles && <div className="mb-3 space-y-2 rounded-xl border border-border p-3 text-xs">
            <p className="text-muted-foreground">До 5 файлов на запрос. В контекст попадают первые 20 000 символов материалов и памяти.</p>
            {!data.files.length && <Link href="/files" className="text-primary">Сначала загрузите текстовые файлы</Link>}
            {data.files.map(file => <label key={file.id} className="flex items-center gap-2"><input type="checkbox" checked={fileIds.includes(file.id)} disabled={busy || (!fileIds.includes(file.id) && fileIds.length >= 5)} onChange={e => setFileIds(current => e.target.checked ? [...current, file.id] : current.filter(id => id !== file.id))} />{file.name}</label>)}
          </div>}
          <textarea aria-label="Сообщение" value={draft} maxLength={16000} rows={3} className={inputClass + ' resize-y'} placeholder="Напишите сообщение… (Enter — отправить, Shift+Enter — новая строка)" onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }} />
          <div className="mt-3 flex items-center justify-between gap-3"><p className="text-[11px] text-muted-foreground">Ответы ИИ могут содержать ошибки. Тариф зависит от модели Z.ai.</p>{busy ? <button type="button" className={button} onClick={() => controller.current?.abort()}><Square className="size-4" />Остановить</button> : <button className={primaryButton} disabled={!draft.trim() || !data.providerConfigured}><Send className="size-4" />Отправить</button>}</div>
        </form>
      </section>
      <aside className={panel + ' h-fit overflow-hidden'}><h3 className="border-b border-border p-4 text-sm font-semibold">История · {data.conversations.length}</h3>
        {!data.conversations.length && <p className="p-4 text-xs text-muted-foreground">Здесь появятся ваши разговоры.</p>}
        <div className="max-h-[65dvh] overflow-y-auto divide-y divide-border/50">{data.conversations.map(c => <div key={c.id} className={'flex items-center gap-1 p-2 ' + (activeConversationId === c.id ? 'bg-primary/10' : '')}><button disabled={busy} onClick={() => selectConversation(c.id)} className="min-w-0 flex-1 p-2 text-left disabled:opacity-50"><p className="truncate text-xs font-medium">{c.title}</p><p className="mt-1 truncate text-[11px] text-muted-foreground">{c.lastMessage || 'Пока пусто'}</p></button><button disabled={busy} className="rounded-lg p-2 text-muted-foreground hover:text-destructive" aria-label={'Удалить разговор ' + c.title} onClick={() => { if (window.confirm('Удалить этот разговор? Перед удалением его можно скачать.')) void action(() => mutate('/conversations/' + c.id, 'DELETE')); }}><Trash2 className="size-3.5" /></button></div>)}</div>
      </aside>
    </div>
  </div>;
}

export function AgentsPage() {
  const { setAgent, setMode } = useSkynetState(); const [, navigate] = useLocation();
  return <div className="animate-rise"><SectionIntro title="Агенты" text="Выберите специализацию для следующего разговора. В режиме агента доступны калькулятор, анализ текста и время." /><div className="grid gap-4 md:grid-cols-2">{agents.map(agent => <article key={agent.id} className={panel + ' flex flex-col p-6'}><Bot className="size-6 text-primary" /><h3 className="mt-4 text-lg font-semibold">{agent.name}</h3><p className="mt-2 flex-1 text-sm leading-6 text-muted-foreground">{agent.description}</p><button className={button + ' mt-5 self-start'} onClick={() => { setAgent(agent.id); setMode('Агент'); navigate('/'); }}>Открыть чат</button></article>)}</div></div>;
}
export function ModelsPage() {
  const { data, model, setModel } = useSkynetState();
  return <div className="animate-rise"><SectionIntro title="Модели" text="Auto выбирает экономичную или более мощную модель по задаче; это может изменить стоимость запроса. Наличие ключа ещё не подтверждает доступ к каждой модели — это проверяется при первом запросе." /><div className="grid gap-4 md:grid-cols-2">{data.models.map(item => { const id = item.id === 'auto' ? 'Auto' : item.id; return <article key={item.id} className={panel + ' p-5'}><h3 className="font-semibold">{item.name}</h3><p className="mt-2 text-sm text-muted-foreground">{item.provider} · {item.type}</p><p className="mt-2 text-xs text-muted-foreground">{item.context}</p><p className="mt-3 text-xs text-primary">{item.status}</p><button className={button + ' mt-4'} onClick={() => setModel(id)}>{model === id ? <><Check className="size-4" />Выбрана</> : 'Выбрать для чата'}</button></article>; })}</div><p className="mt-5 text-sm text-muted-foreground">Постоянную модель по умолчанию можно выбрать в <Link href="/settings" className="text-primary">настройках</Link>. Список моделей задаётся на сервере.</p></div>;
}
export function FilesPage() {
  const { data, mutate } = useSkynetState(); const [query, setQuery] = useState(''); const [error, setError] = useState(''); const [working, setWorking] = useState(false);
  const upload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]; event.target.value = ''; if (!file) return;
    setWorking(true); setError('');
    try { if (!/\.(txt|md|csv|json)$/i.test(file.name)) throw new Error('Выберите TXT, MD, CSV или JSON.'); if (file.size > 400000) throw new Error('Файл слишком большой: максимум 100 000 символов.'); const content = await file.text(); if (content.includes('\u0000')) throw new Error('Нужен текстовый файл UTF-8.'); await mutate('/files', 'POST', { name: file.name, content }); }
    catch (e) { setError(errorText(e)); } finally { setWorking(false); }
  };
  return <div className="animate-rise"><SectionIntro title="Файлы" text="Загрузите TXT, MD, CSV или JSON в UTF-8, затем прикрепите их в чате. До 100 000 символов в файле; PDF и изображения пока не поддерживаются." action={<label className={primaryButton}><Upload className="size-4" />{working ? 'Загрузка…' : 'Загрузить'}<input aria-label="Загрузить текстовый файл" disabled={working} type="file" accept=".txt,.md,.csv,.json" className="hidden" onChange={e => void upload(e)} /></label>} /><Notice text={error} /><input aria-label="Поиск файлов" className={inputClass + ' mb-4'} value={query} onChange={e => setQuery(e.target.value)} placeholder="Поиск по имени" />
    {!data.files.length ? <Empty title="Материалов пока нет" text="Добавьте файл, чтобы использовать его в разговоре." /> : <div className={panel + ' divide-y divide-border/50'}>{data.files.filter(f => f.name.toLowerCase().includes(query.toLowerCase())).map(file => <div key={file.id} className="flex items-center gap-3 p-4"><FileText className="size-5 shrink-0 text-primary" /><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{file.name}</p><p className="mt-1 text-xs text-muted-foreground">{file.type} · {file.size}</p></div><button className={button} aria-label={'Скачать ' + file.name} onClick={() => download(file.name, file.content)}><Download className="size-4" /></button><button className={button} aria-label={'Удалить ' + file.name} onClick={() => { if (window.confirm('Удалить файл ' + file.name + '?')) void mutate('/files/' + file.id, 'DELETE').catch(e => setError(errorText(e))); }}><Trash2 className="size-4" /></button></div>)}</div>}</div>;
}
export function MemoryPage() {
  const { data, mutate } = useSkynetState(); const [title, setTitle] = useState(''); const [text, setText] = useState(''); const [category, setCategory] = useState<MemoryEntry['category']>('Факты'); const [error, setError] = useState(''); const [working, setWorking] = useState(false);
  const add = async () => { setWorking(true); setError(''); try { await mutate('/memory', 'POST', { title, text, category }); setTitle(''); setText(''); } catch (e) { setError(errorText(e)); } finally { setWorking(false); } };
  return <div className="animate-rise"><SectionIntro title="Память" text="Сохраните факты о себе и проектах. SKYNET подбирает до трёх подходящих записей по словам из запроса. Записи добавляются вами вручную." /><Notice text={error} />{!data.settings.memoryEnabled && <Notice text="Использование памяти сейчас выключено в настройках." />}
    <form className={panel + ' mb-5 space-y-3 p-5'} onSubmit={e => { e.preventDefault(); void add(); }}><input aria-label="Название записи" required maxLength={200} className={inputClass} placeholder="Например: мой проект" value={title} onChange={e => setTitle(e.target.value)} /><select aria-label="Категория памяти" className={inputClass} value={category} onChange={e => setCategory(e.target.value as MemoryEntry['category'])}>{['Факты', 'Проекты', 'Пользовательские предпочтения', 'Контекст разговора', 'Системные настройки'].map(c => <option key={c}>{c}</option>)}</select><textarea aria-label="Текст записи" required maxLength={4000} rows={3} className={inputClass} placeholder="Что помощнику стоит учитывать?" value={text} onChange={e => setText(e.target.value)} /><button className={primaryButton} disabled={working}><Plus className="size-4" />Сохранить запись</button></form>
    {!data.memory.length ? <Empty title="Память пуста" text="Добавьте первую запись выше." /> : <div className="grid gap-4 md:grid-cols-2">{data.memory.map(item => <article key={item.id} className={panel + ' p-5'}><div className="flex items-start gap-3"><div className="flex-1"><p className="text-[11px] text-primary">{item.category}</p><h3 className="mt-1 font-semibold">{item.title}</h3></div><button aria-label={'Удалить запись ' + item.title} className={button} onClick={() => { if (window.confirm('Удалить запись памяти?')) void mutate('/memory/' + item.id, 'DELETE').catch(e => setError(errorText(e))); }}><Trash2 className="size-4" /></button></div><p className="mt-3 whitespace-pre-wrap break-words text-sm text-muted-foreground">{item.text}</p></article>)}</div>}
  </div>;
}
function ToolCard({ id, title, description, placeholder }: { id: string; title: string; description: string; placeholder: string }) {
  const [input, setInput] = useState(''); const [result, setResult] = useState(''); const [working, setWorking] = useState(false);
  const run = async () => { setWorking(true); try { const value = await api<{ output: string; success: boolean }>('/tools/' + id, { method: 'POST', body: JSON.stringify({ input }) }); setResult(value.output); } catch (e) { setResult(errorText(e)); } finally { setWorking(false); } };
  return <form className={panel + ' p-5'} onSubmit={e => { e.preventDefault(); void run(); }}>{id === 'time' ? <Clock3 className="size-5 text-primary" /> : <Calculator className="size-5 text-primary" />}<h3 className="mt-3 font-semibold">{title}</h3><p className="my-3 text-sm text-muted-foreground">{description}</p>{id !== 'time' && <textarea required maxLength={16000} aria-label={title} rows={3} className={inputClass} value={input} onChange={e => setInput(e.target.value)} placeholder={placeholder} />}<button disabled={working} className={button + ' mt-3'}>{working ? 'Выполняется…' : 'Выполнить'}</button>{result && <output className="mt-4 block whitespace-pre-wrap break-words text-sm text-primary">{result}</output>}</form>;
}
export function ToolsPage() { return <div className="animate-rise"><SectionIntro title="Инструменты" text="Эти действия выполняются на сервере без запросов к языковой модели." /><div className="grid gap-4 lg:grid-cols-3"><ToolCard id="calculator" title="Калькулятор" description="Скобки и действия + − × ÷. Используйте точку в дробных числах." placeholder="(12 + 8) * 3 / 2" /><ToolCard id="text-analyzer" title="Анализ текста" description="Количество символов, слов и предложений." placeholder="Вставьте текст" /><ToolCard id="time" title="Время в Москве" description="Текущие дата и время в часовом поясе Europe/Moscow." placeholder="" /></div></div>; }
export function SettingsPage() {
  const { data, mutate, setModel } = useSkynetState(); const [settings, setSettings] = useState(data.settings); const [notice, setNotice] = useState(''); const [working, setWorking] = useState(false);
  const save = async () => { setWorking(true); setNotice(''); try { await mutate('/settings', 'PUT', settings); setModel(settings.model); setNotice('Настройки сохранены.'); } catch (e) { setNotice(errorText(e)); } finally { setWorking(false); } };
  return <div className="animate-rise"><SectionIntro title="Настройки" text="Ваше рабочее пространство сохраняется на сервере." /><form className={panel + ' max-w-2xl space-y-5 p-5'} onSubmit={e => { e.preventDefault(); void save(); }}><label className="block text-sm">Имя<input className={inputClass + ' mt-2'} required maxLength={100} value={settings.name} onChange={e => setSettings({ ...settings, name: e.target.value })} /></label><label className="block text-sm">Часовой пояс для дат<input className={inputClass + ' mt-2'} required value={settings.timezone} onChange={e => setSettings({ ...settings, timezone: e.target.value })} placeholder="Europe/Moscow" /></label><label className="block text-sm">Модель по умолчанию<select className={inputClass + ' mt-2'} value={settings.model} onChange={e => setSettings({ ...settings, model: e.target.value })}>{data.models.map(m => <option key={m.id} value={m.id === 'auto' ? 'Auto' : m.id}>{m.name}</option>)}</select></label><label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={settings.memoryEnabled} onChange={e => setSettings({ ...settings, memoryEnabled: e.target.checked })} />Использовать сохранённую память в ответах</label><button className={primaryButton} disabled={working}>Сохранить настройки</button><Notice text={notice} /></form>{data.authMode === 'accounts' && <TelegramSettings />}<p className="mt-5 max-w-2xl text-sm leading-6 text-muted-foreground">{data.authMode === 'accounts' ? 'Ваш аккаунт и данные хранятся в PostgreSQL. Ключ модели задаёт администратор сервера. Кнопка «Выйти» отзывает текущую сессию.' : 'Ключ Z.ai и общий пароль входа хранятся в секретах сервера. После изменения секретов перезапустите приложение. Смена общего пароля завершит старые сеансы.'}</p></div>;
}
export function LogsPage() {
  const { data, reload } = useSkynetState(); const [error, setError] = useState('');
  return <div className="animate-rise"><SectionIntro title="Журнал" text="Последние 300 событий обработки запросов: модель, память, инструменты и ошибки." action={<button className={button} onClick={() => void reload().catch(e => setError(errorText(e)))}><RefreshCw className="size-4" />Обновить</button>} /><Notice text={error} />{!data.logs.length ? <Empty title="Событий пока нет" text="Журнал появится после первого запроса к модели." /> : <div className={panel + ' divide-y divide-border/50'}>{data.logs.map((entry, index) => <article className="p-4" key={entry.requestId + '-' + index}><div className="flex flex-wrap justify-between gap-2"><p className="text-sm">{entry.message}</p><time className="text-xs text-muted-foreground">{formatDate(entry.timestamp, data.settings.timezone)}</time></div><p className="mt-1 break-all text-[10px] text-muted-foreground">{entry.stage} · {entry.requestId}</p><pre className="mt-2 whitespace-pre-wrap break-words text-xs text-primary/80">{JSON.stringify(entry.metadata, null, 2)}</pre></article>)}</div>}</div>;
}
export function MorePage() { return <div><SectionIntro title="Ещё" text="Настройки и состояние рабочего пространства." /><div className="grid gap-3 sm:grid-cols-2">{[['/tools', 'Инструменты'], ['/settings', 'Настройки'], ['/logs', 'Журнал'], ['/system', 'О системе'], ['/help', 'Помощь']].map(([href, title]) => <Link key={href} href={href} className={panel + ' p-5 font-medium hover:border-primary/50'}>{title} →</Link>)}</div></div>; }
export function SystemPage() {
  const { data } = useSkynetState();
  return <div><SectionIntro title="О системе" text="SKYNET 0.5 — личный помощник на Amvera с моделями Z.ai." /><div className={panel + ' max-w-3xl space-y-4 p-6 text-sm leading-7'}><p>Подключение Z.ai: <span className="text-primary">{data.providerConfigured ? 'ключ настроен; доступ проверяется запросом' : 'нужен API-ключ'}</span>.</p><p>Разговоры, файлы, память, настройки и журнал сохраняются на сервере. {data.authMode === 'accounts' ? 'Каждый аккаунт имеет отдельное рабочее пространство.' : 'Личный режим: рабочее пространство общее для всех, кто знает пароль входа.'}</p><p>Режим «Анализ» просит модель разбирать предположения; для GLM-4.7 и GLM-4.6 включает режим рассуждений. «Агент» выбирает специализацию и подходящие локальные инструменты.</p><p>В этой версии доступны текстовый чат и текстовые файлы. Поиск в интернете, создание изображений и видео, отправка сообщений и запуск кода не подключены.</p></div></div>;
}
export function HelpPage() { return <div><SectionIntro title="Помощь" text="Как использовать SKYNET." /><div className={panel + ' max-w-3xl space-y-5 p-6 text-sm leading-7'}><p><strong>Первый разговор.</strong> Откройте чат, выберите модель и напишите сообщение. Ответ появляется постепенно; его можно остановить.</p><p><strong>Файлы и память.</strong> Загрузите текст в разделе «Файлы» и отметьте его скрепкой в чате. Факты для повторного использования добавьте в «Память». При длинном разговоре приложение сокращает старую историю, сохраняя последний вопрос.</p><p><strong>Не приходит ответ.</strong> Проверьте сообщение об ошибке и раздел «Журнал». Отказ Z.ai может означать неверный ключ, недоступную модель, исчерпанный баланс или временный лимит. При ручном выборе приложение не подменяет модель. Режим Auto может выбрать более дорогую модель; в тестовом развёртывании вызов дополнительно ограничен серверным допуском.</p><p><strong>Сохранение.</strong> Разговор можно скачать кнопкой со стрелкой. Для резервной копии всего пространства используйте резервное копирование постоянного хранилища в Amvera.</p></div></div>; }

