import { type ReactNode } from 'react';
import { AuthGate } from '@/components/auth-gate';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import {
  Route,
  Switch,
  Router as WouterRouter,
  useLocation,
} from 'wouter';
import { SkynetShell } from '@/components/skynet-shell';
import { AgentsPage, ChatPage, FilesPage, HelpPage, LogsPage, MemoryPage, ModelsPage, MorePage, SettingsPage, SystemPage, ToolsPage } from '@/pages/skynet-pages';
import { AlertTriangle, ArrowLeft } from 'lucide-react';
import { Link } from 'wouter';
import { SkynetStateProvider } from '@/state/skynet-state';

const queryClient = new QueryClient();

function NotFound() {
  return <div className="flex min-h-[100dvh] items-center justify-center bg-background px-5 text-center"><div><div className="mx-auto grid size-14 place-items-center rounded-2xl border border-destructive/30 bg-destructive/10 text-destructive"><AlertTriangle className="size-6" /></div><h1 className="mt-5 font-display text-2xl font-semibold">Контур не найден</h1><p className="mt-2 text-sm text-muted-foreground">Такого раздела пока нет в маршруте SKYNET.</p><Link href="/" className="mt-6 inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-xs font-semibold text-primary-foreground"><ArrowLeft className="size-3.5" /> Вернуться в чат</Link></div></div>;
}

function Router() {
  return (
    // Keep a shared shell (sidebar, navbar) outside the boundary so it
    // survives a page crash.
    <RoutedErrorBoundary>
        <AppFrame />
    </RoutedErrorBoundary>
  );
}

function AppFrame() {
  const [location] = useLocation();
  const titles: Record<string, [string, string]> = {
    '/': ['Чат', 'Основной контур'],
    '/agents': ['Агенты', 'Командный контур'],
    '/models': ['Модели', 'Мозговой слой'],
    '/files': ['Файлы', 'Контекстный слой'],
    '/memory': ['Память', 'Контур памяти'],
    '/tools': ['Инструменты', 'Панель действий'],
    '/settings': ['Настройки', 'Системный контур'],
    '/more': ['Ещё', 'Системный контур'],
    '/logs': ['Логи', 'Системный контур'],
    '/system': ['О системе', 'Системный контур'],
    '/help': ['Помощь', 'Системный контур'],
  };
  const [title, eyebrow] = titles[location] || ['SKYNET', 'Личный интеллект'];
  return <SkynetShell title={title} eyebrow={eyebrow}>
    <Switch>
      <Route path="/" component={ChatPage} />
      <Route path="/agents"><AgentsPage /></Route>
      <Route path="/models"><ModelsPage /></Route>
      <Route path="/files"><FilesPage /></Route>
      <Route path="/memory"><MemoryPage /></Route>
      <Route path="/tools"><ToolsPage /></Route>
      <Route path="/settings"><SettingsPage /></Route>
      <Route path="/more"><MorePage /></Route>
      <Route path="/logs"><LogsPage /></Route>
      <Route path="/system"><SystemPage /></Route>
      <Route path="/help"><HelpPage /></Route>
      <Route component={NotFound} />
    </Switch>
  </SkynetShell>;
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  return <ErrorBoundary>{children}</ErrorBoundary>;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <AuthGate><SkynetStateProvider>
          <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
            <Router />
          </WouterRouter>
          <Toaster />
        </SkynetStateProvider></AuthGate>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
