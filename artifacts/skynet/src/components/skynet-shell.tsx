import { type ReactNode } from 'react';
import { useSkynetState } from '@/state/skynet-state';
import { api } from '@/services/api';
import { Link, useLocation } from 'wouter';
import {
  Bot, BrainCircuit, Boxes, FileStack, MessageSquare,
  Settings, Sparkles, Wrench, PanelLeft, Radio, Command,
} from 'lucide-react';

type NavItem = { href: string; label: string; icon: typeof MessageSquare };

const navItems: NavItem[] = [
  { href: '/', label: 'Чат', icon: MessageSquare },
  { href: '/agents', label: 'Агенты', icon: Bot },
  { href: '/models', label: 'Модели', icon: Boxes },
  { href: '/files', label: 'Файлы', icon: FileStack },
  { href: '/memory', label: 'Память', icon: BrainCircuit },
  { href: '/tools', label: 'Инструменты', icon: Wrench },
  { href: '/settings', label: 'Настройки', icon: Settings },
];

export function SkynetMark({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`flex items-center ${compact ? 'gap-2' : 'gap-3'}`}>
      <div className="relative grid size-9 place-items-center rounded-xl border border-primary/30 bg-primary/10 text-primary shadow-[0_0_24px_rgba(125,164,255,.12)]">
        <span className="absolute size-4 rounded-full border border-primary/70" />
        <span className="size-1.5 rounded-full bg-primary" />
      </div>
      {!compact && <div><div className="font-display text-[15px] font-semibold tracking-[.23em] text-foreground">SKYNET</div><div className="text-[10px] uppercase tracking-[.18em] text-muted-foreground">личный интеллект</div></div>}
    </div>
  );
}

function NavLink({ item, mobile = false }: { item: NavItem; mobile?: boolean }) {
  const [location] = useLocation();
  const active = item.href === '/' ? location === '/' : location.startsWith(item.href);
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      data-testid={`link-nav-${item.label}`}
      className={`${mobile ? 'flex min-w-0 flex-1 flex-col items-center gap-1 py-2 text-[10px]' : 'group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm'} focus-ring transition-colors ${active ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-white/[.045] hover:text-foreground'}`}
    >
      <Icon className={mobile ? 'size-[18px]' : 'size-[17px]'} strokeWidth={active ? 2.2 : 1.7} />
      <span className={mobile ? 'truncate' : ''}>{item.label}</span>
      {!mobile && active && <span className="ml-auto size-1 rounded-full bg-primary" />}
    </Link>
  );
}

export function SkynetShell({ children, title, eyebrow }: { children: ReactNode; title: string; eyebrow?: string }) {
  const { data } = useSkynetState();
  const [location] = useLocation();
  return (
    <div className="subtle-grid min-h-[100dvh] bg-background">
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-[238px] flex-col border-r border-border/70 bg-[#0d101b]/95 px-4 py-5 backdrop-blur-xl lg:flex">
        <div className="px-2"><SkynetMark /></div>
        <div className="mt-10 flex items-center gap-2 px-3 text-[10px] font-semibold uppercase tracking-[.2em] text-muted-foreground/70"><PanelLeft className="size-3.5" /> Командный центр</div>
        <nav className="mt-3 space-y-1">
          {navItems.map((item) => <NavLink key={item.href} item={item} />)}
        </nav>
        <div className="mt-auto space-y-3">
          <div className="rounded-2xl border border-primary/15 bg-primary/[.045] p-3.5">
            <div className="flex items-center gap-2 text-xs font-medium text-primary"><Radio className="size-3.5" /> {data.providerConfigured ? 'Z.ai настроен' : 'Нужен ключ Z.ai'}</div>
            <div className="mt-2.5 flex items-center justify-between text-[11px] text-muted-foreground"><span>Личный помощник</span><span className="font-mono text-foreground/80">v0.5.0</span></div>
          </div>
          <div className="flex items-center gap-3 border-t border-border/70 px-2 pt-4">
            <div className="grid size-8 place-items-center rounded-full bg-gradient-to-br from-primary/80 to-accent/80 text-xs font-bold text-[#101321]">Я</div>
            <div className="min-w-0"><p className="truncate text-xs font-medium">{data.settings.name}</p><p className="truncate text-[10px] text-muted-foreground">Личный контур</p></div>
          </div>
        </div>
      </aside>
      <div className="lg:pl-[238px]">
        <header className="sticky top-0 z-10 flex h-[72px] items-center justify-between border-b border-border/60 bg-background/75 px-4 backdrop-blur-xl sm:px-7">
          <div className="flex min-w-0 items-center gap-3">
            <div className="lg:hidden"><SkynetMark compact /></div>
            <div className="hidden h-5 w-px bg-border sm:block lg:hidden" />
            <div className="min-w-0"><p className="truncate text-[10px] font-semibold uppercase tracking-[.19em] text-primary/80">{eyebrow || 'SKYNET / workspace'}</p><h1 className="truncate font-display text-lg font-semibold tracking-tight text-foreground sm:text-xl">{title}</h1></div>
          </div>
          <div className="flex items-center gap-2 sm:gap-3">
            <button onClick={() => void api('/logout', { method: 'POST' }).then(() => window.dispatchEvent(new Event('skynet:logout')))} className="rounded-lg border border-border px-3 py-2 text-xs text-muted-foreground">Выйти</button>
            <div className="grid size-8 place-items-center rounded-full border border-border/70 bg-secondary text-[11px] font-semibold text-primary">Я</div>
          </div>
        </header>
        <main className="mx-auto max-w-[1440px] px-4 pb-28 pt-6 sm:px-7 sm:pt-8 lg:pb-10">{children}</main>
      </div>
      <nav className="fixed inset-x-0 bottom-0 z-30 flex border-t border-border/80 bg-[#0d101b]/95 px-2 pb-[env(safe-area-inset-bottom)] pt-1 backdrop-blur-xl lg:hidden">
        {navItems.slice(0, 5).map((item) => <NavLink key={item.href} item={item} mobile />)}
        <Link href="/more" data-testid="link-nav-more-mobile" className={`flex min-w-0 flex-1 flex-col items-center gap-1 py-2 text-[10px] ${location === '/more' ? 'text-primary' : 'text-muted-foreground'}`}><Settings className="size-[18px]" /><span>Ещё</span></Link>
      </nav>
    </div>
  );
}

export function SectionIntro({ label, title, text, action }: { label?: string; title: string; text: string; action?: ReactNode }) {
  return <div className="mb-7 flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><div className="mb-2 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[.2em] text-primary/80"><Sparkles className="size-3.5" /> {label || 'Контур SKYNET'}</div><h2 className="font-display text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">{title}</h2><p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">{text}</p></div>{action}</div>;
}