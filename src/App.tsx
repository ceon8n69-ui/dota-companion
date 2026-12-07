import { Component, lazy, Suspense, type ReactNode } from 'react';
import { createHashRouter, RouterProvider } from 'react-router-dom';
import { AppShell } from './components/layout/AppShell';
import { Button, Spinner } from './components/ui';

const Dashboard = lazy(() => import('./pages/Dashboard/DashboardPage'));
const SkinStudio = lazy(() => import('./pages/SkinStudio/SkinStudioPage'));
const Heroes = lazy(() => import('./pages/Heroes/HeroesPage'));
const HeroDetail = lazy(() => import('./pages/Heroes/HeroDetailPage'));
const Settings = lazy(() => import('./pages/Settings/SettingsPage'));
const Matches = lazy(() => import('./pages/Matches/MatchesPage'));
const MatchDetail = lazy(() => import('./pages/Matches/MatchDetailPage'));
const Analytics = lazy(() => import('./pages/Analytics/AnalyticsPage'));
const ViewerWindow = lazy(() => import('./pages/Viewer/ViewerWindowPage'));
const DraftAnalyzer = lazy(() => import('./pages/DraftAnalyzer/DraftAnalyzerPage'));
const BuildAssistant = lazy(() => import('./pages/BuildAssistant/BuildAssistantPage'));
const LiveOverlay = lazy(() => import('./pages/LiveOverlay/LiveOverlayPage'));
const OverlayWindow = lazy(() => import('./pages/Overlay/OverlayPage'));

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  override componentDidCatch(error: Error) {
    window.api?.logError(error.message, error.stack);
  }
  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" className="panel m-8 p-6">
        <h2 className="font-display text-2xl font-semibold">Экран не загрузился</h2>
        <p className="mt-2 text-muted">{this.state.error.message}</p>
        <p className="mt-1 text-sm text-faint">Ошибка записана в журнал. Попробуйте открыть экран снова.</p>
        <Button className="mt-4" onClick={() => this.setState({ error: null })}>
          Открыть снова
        </Button>
      </div>
    );
  }
}

const page = (el: ReactNode) => (
  <ErrorBoundary>
    <Suspense fallback={<Spinner />}>{el}</Suspense>
  </ErrorBoundary>
);

const router = createHashRouter([
  { path: '/viewer/:heroId', element: page(<ViewerWindow />) },
  { path: '/overlay-window', element: page(<OverlayWindow />) },
  {
    path: '/',
    element: <AppShell />,
    children: [
      { index: true, element: page(<Dashboard />) },
      { path: 'skins', element: page(<SkinStudio />) },
      { path: 'heroes', element: page(<Heroes />) },
      { path: 'heroes/:id', element: page(<HeroDetail />) },
      { path: 'settings', element: page(<Settings />) },
      { path: 'draft', element: page(<DraftAnalyzer />) },
      { path: 'builds', element: page(<BuildAssistant />) },
      { path: 'overlay', element: page(<LiveOverlay />) },
      { path: 'matches', element: page(<Matches />) },
      { path: 'matches/:id', element: page(<MatchDetail />) },
      { path: 'analytics', element: page(<Analytics />) },
    ],
  },
]);

export function App() {
  return <RouterProvider router={router} />;
}
