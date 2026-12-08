import { useEffect } from 'react';
import { Loader2, Pause } from 'lucide-react';
import { CatchUpPromptSheet } from './components/CatchUpPromptSheet';
import { MediaInsightsModal } from './components/MediaInsightsModal';
import { NavChrome } from './components/NavChrome';
import { NotificationsSheet } from './components/NotificationsSheet';
import { SettingsModal } from './components/SettingsModal';
import { SmartImportModal } from './components/SmartImportModal';
import { ToastBanner } from './components/ToastBanner';
import { CueProvider, useCueStore } from './store/useCueStore';
import { applyDomainAccentsToRoot } from './utils/appearance';
import { EntityDetailView } from './views/EntityDetailView';
import { GameDetailView } from './views/GameDetailView';
import { JournalDiaryView } from './views/JournalDiaryView';
import { JournalHistoryView } from './views/JournalHistoryView';
import { JournalView } from './views/JournalView';
import { LibraryGridView } from './views/LibraryGridView';
import { MovieDetailView } from './views/MovieDetailView';
import { PlayView } from './views/PlayView';
import { QueueView } from './views/QueueView';
import { ReadDetailView } from './views/ReadDetailView';
import { ReadEditionsView } from './views/ReadEditionsView';
import { ReadView } from './views/ReadView';
import { SearchView } from './views/SearchView';
import { ShowDetailView } from './views/ShowDetailView';
import { WatchView } from './views/WatchView';

function CueShell() {
  const {
    state,
    route,
    toast,
    dismissToast,
    catchUpPrompt,
    hydrationQueue,
    pauseBackgroundHydration,
  } = useCueStore();

  useEffect(() => {
    applyDomainAccentsToRoot(state.settings.domainAccents);
  }, [
    state.settings.domainAccents?.watch,
    state.settings.domainAccents?.read,
    state.settings.domainAccents?.play,
  ]);

  const activeDomain: 'watch' | 'read' | 'play' | 'neutral' =
    route.view === 'watch' ||
    route.view === 'show-detail' ||
    route.view === 'movie-detail' ||
    route.view === 'library-watch'
      ? 'watch'
      : route.view === 'read' ||
          route.view === 'read-detail' ||
          route.view === 'read-editions' ||
          route.view === 'library-read'
        ? 'read'
        : route.view === 'play' || route.view === 'game-detail' || route.view === 'library-play'
          ? 'play'
          : route.view === 'entity-detail' && route.entity.domainHint
            ? route.entity.domainHint
            : 'neutral';

  const renderView = () => {
    switch (route.view) {
      case 'queue':
        return <QueueView />;
      case 'watch':
        return <WatchView calendarMode={route.calendarMode} />;
      case 'read':
        return <ReadView calendarMode={route.calendarMode} />;
      case 'play':
        return <PlayView calendarMode={route.calendarMode} />;
      case 'journal':
        return <JournalView />;
      case 'journal-history':
        return <JournalHistoryView />;
      case 'journal-diary':
        return <JournalDiaryView initialDomain={route.domain} />;
      case 'search':
        return <SearchView subView={route.subView} />;
      case 'show-detail':
        return <ShowDetailView showId={route.showId} />;
      case 'movie-detail':
        return <MovieDetailView movieId={route.movieId} />;
      case 'read-detail':
        return <ReadDetailView readId={route.readId} />;
      case 'read-editions':
        return <ReadEditionsView readId={route.readId} />;
      case 'game-detail':
        return <GameDetailView gameId={route.gameId} />;
      case 'library-all':
        return <LibraryGridView mode="all" />;
      case 'library-watch':
        return <LibraryGridView mode="watch" />;
      case 'library-read':
        return <LibraryGridView mode="read" />;
      case 'library-play':
        return <LibraryGridView mode="play" />;
      case 'list-detail':
        return <LibraryGridView mode="list" listId={route.listId} />;
      case 'entity-detail':
        return <EntityDetailView entity={route.entity} />;
    }
  };

  return (
    <div data-domain={activeDomain} className="min-h-dvh bg-background text-ink relative">
      <NavChrome />
      <main>{renderView()}</main>

      {hydrationQueue.running && (
        <div
          className="fixed bottom-20 md:bottom-5 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-3 py-1.5 rounded-full bg-surface/95 border border-watch/30 shadow-lg backdrop-blur-md text-xs text-ink"
          role="status"
          aria-live="polite"
        >
          <Loader2 className="w-3.5 h-3.5 text-watch animate-spin shrink-0" />
          <span className="tabular-nums truncate max-w-[200px]">
            Syncing {hydrationQueue.done}/{hydrationQueue.total} imports…
          </span>
          <button
            type="button"
            onClick={pauseBackgroundHydration}
            aria-label="Pause background import sync"
            className="h-5 w-5 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-ink-dim hover:text-ink"
          >
            <Pause className="w-3 h-3" />
          </button>
        </div>
      )}

      {toast && (
        <ToastBanner
          key={toast.id}
          toast={toast}
          onDismiss={dismissToast}
          lifted={Boolean(catchUpPrompt)}
        />
      )}

      <CatchUpPromptSheet />
      <NotificationsSheet />
      <SettingsModal />
      <SmartImportModal />
      <MediaInsightsModal />
    </div>
  );
}

export default function App() {
  return (
    <CueProvider>
      <CueShell />
    </CueProvider>
  );
}
