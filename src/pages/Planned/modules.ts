export interface PlannedModule {
  path: string;
  title: string;
  stage: number;
  purpose: string;
  features: string[];
}

/** Modules scheduled for later stages (spec section 10). Shown honestly instead of mock screens. */
export const PLANNED_MODULES: PlannedModule[] = [
  {
    path: '/builds',
    title: 'Build Assistant',
    stage: 6,
    purpose: 'Ситуационные сборки под конкретный драфт.',
    features: [
      'Популярная сборка и сборка против вражеского драфта',
      'Защитные, атакующие и ситуативные предметы с приоритетом',
      'Порядок прокачки способностей и таланты',
      'Объяснение, почему предмет полезен именно в этом матче',
      'Анализ эффективности собственных сборок',
    ],
  },
  {
    path: '/overlay',
    title: 'Live Overlay',
    stage: 7,
    purpose: 'Информационное окно поверх игры на основе официального Game State Integration.',
    features: [
      'Режимы Compact, Full, Draft, Items, Statistics',
      'Перемещение, размер, прозрачность, сохранение положения',
      'Горячие клавиши и сквозные клики, когда панель не используется',
      'Автоматическое обнаружение игры',
      'Только данные, которые Valve открыто передаёт через GSI',
    ],
  },
  {
    path: '/analytics',
    title: 'Аналитика и AI Coach',
    stage: 8,
    purpose: 'Персональная статистика и отчёты по реальным матчам.',
    features: [
      'Винрейт, KDA, GPM, XPM по героям и позициям',
      'Лучшие и худшие матчапы, история сборок',
      'Сравнение матчей и разбор ошибок',
      'Отчёт AI Coach только по фактически доступным данным',
    ],
  },
  {
    path: '/matches',
    title: 'История матчей',
    stage: 8,
    purpose: 'Локальный архив ваших матчей с резервным копированием.',
    features: ['Импорт матчей по SteamID', 'Детали матча: предметы, способности, таймлайн', 'Хранение в локальной базе без потерь'],
  },
];
