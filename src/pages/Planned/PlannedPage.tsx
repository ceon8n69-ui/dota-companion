import { Link } from 'react-router-dom';
import { PageHeader } from '@/components/ui';
import type { PlannedModule } from './modules';

export default function PlannedPage({ module: m }: { module: PlannedModule }) {
  return (
    <div>
      <PageHeader title={m.title} subtitle={m.purpose} />
      <section className="panel max-w-3xl p-6">
        <h2 className="font-display text-xl font-semibold">Модуль появится на этапе {m.stage}</h2>
        <p className="mt-1 text-muted">
          Архитектура и интерфейсы движка уже заложены. Экран заработает, когда будет готов источник реальных данных —
          демонстрационных цифр здесь не будет.
        </p>
        <h3 className="mt-5 font-display text-lg font-semibold">Что войдёт</h3>
        <ul className="mt-2 space-y-1.5">
          {m.features.map((f) => (
            <li key={f} className="flex gap-2.5 text-sm">
              <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-hidden />
              {f}
            </li>
          ))}
        </ul>
        <p className="mt-6 text-sm text-muted">
          Уже работает: <Link to="/skins" className="text-sky hover:underline">Skin Studio</Link> и{' '}
          <Link to="/heroes" className="text-sky hover:underline">база героев и предметов</Link>.
        </p>
      </section>
    </div>
  );
}
