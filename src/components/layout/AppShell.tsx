import {
  BarChart3,
  Crosshair,
  History,
  Home,
  Layers,
  MonitorSmartphone,
  Settings,
  Shirt,
  Swords,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import type { DataProgress } from '@core/contracts/api';
import { onMainEvent } from '@/lib/api';
import { invalidateMatches, useAppInfo } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { useDraftSync } from '@/pages/DraftAnalyzer/useDraftSync';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
}

const NAV: NavItem[] = [
  { to: '/', label: 'Главная', icon: Home },
  { to: '/skins', label: 'Skin Studio', icon: Shirt },
  { to: '/heroes', label: 'Герои и предметы', icon: Users },
  { to: '/draft', label: 'Draft Analyzer', icon: Swords },
  { to: '/builds', label: 'Build Assistant', icon: Layers },
  { to: '/overlay', label: 'Live Overlay', icon: MonitorSmartphone },
  { to: '/analytics', label: 'Аналитика', icon: BarChart3 },
  { to: '/matches', label: 'История матчей', icon: History },
  { to: '/settings', label: 'Настройки', icon: Settings },
];

export function AppShell() {
  const navigate = useNavigate();
  const { data: info } = useAppInfo();
  const [progress, setProgress] = useState<DataProgress | null>(null);
  useDraftSync();
  const qc = useQueryClient();
  // Background match imports (startup, after a game) refresh history and analytics screens.
  useEffect(() => onMainEvent('matches.synced', () => invalidateMatches(qc)), [qc]);

  useEffect(() => onMainEvent('navigate', (route) => navigate(route)), [navigate]);
  useEffect(
    () =>
      onMainEvent('data.progress', (p) => {
        setProgress(p.done >= p.total ? null : p);
      }),
    [],
  );

  return (
    <div className="flex h-full">
      <aside className="flex w-[232px] shrink-0 flex-col border-r border-line bg-panel-2">
        <div className="drag-region flex h-16 items-center gap-2.5 px-5">
          <Crosshair className="h-6 w-6 text-accent" aria-hidden />
          <div className="leading-tight">
            <div className="font-display text-[19px] font-bold">Dota Companion</div>
            <div className="text-xs text-muted">{info?.patch ? `Патч ${info.patch}` : 'Локальная база'}</div>
          </div>
        </div>
        <nav aria-label="Разделы" className="flex-1 space-y-0.5 px-3 py-2">
          {NAV.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className={({ isActive }) =>
                cn(
                  'no-drag flex items-center gap-3 rounded-md px-3 py-2 text-[14px] font-medium transition-colors',
                  isActive ? 'bg-accent/15 text-text shadow-[inset_2px_0_0_var(--color-accent)]' : 'text-muted hover:bg-white/5 hover:text-text',
                )
              }
            >
              <Icon className="h-[18px] w-[18px]" aria-hidden />
              <span className="flex-1">{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-line px-5 py-3 text-xs text-muted" aria-live="polite">
          {progress ? (
            <div>
              <div className="mb-1.5 text-text">Обновление данных: {progress.step}</div>
              <div className="h-1 overflow-hidden rounded bg-line">
                <div className="h-full bg-sky transition-all" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
              </div>
            </div>
          ) : (
            <span>Версия {info?.appVersion ?? '…'}</span>
          )}
        </div>
      </aside>
      <main className="min-w-0 flex-1 overflow-y-auto">
        <div className="drag-region h-9" />
        <div className="mx-auto max-w-[1480px] px-8 pb-10">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
