import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { Moon, ShieldAlert, ShieldCheck, Sun } from 'lucide-react';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { Su53ExtractorView } from './components/Su53ExtractorView';

const GrcMonitoringView = lazy(() =>
  import('./components/GrcMonitoringView').then((m) => ({
    default: m.GrcMonitoringView,
  }))
);

type AppModule = 'su53' | 'grc';
type ThemeMode = 'light' | 'dark';

const THEME_STORAGE_KEY = 'sap_su53_theme_v1';

function loadInitialTheme(): ThemeMode {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
    if (document.documentElement.classList.contains('dark')) return 'dark';
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';
  } catch {
    return 'light';
  }
}

export default function App() {
  const [activeModule, setActiveModule] = useState<AppModule>('su53');
  const [theme, setTheme] = useState<ThemeMode>(loadInitialTheme);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  return (
    <div className="su53-scope min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 transition-colors duration-200">
      {/* Top Bar */}
      <header className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border-b border-slate-200/90 dark:border-slate-800 sticky top-0 z-20 transition-colors duration-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3 sm:gap-6">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveModule('su53');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="inline-flex items-center gap-2.5 text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            <img
              src="/logo-sap-basis.png"
              alt="SAP Basis - Extrator SU53"
              className="h-9 w-9 object-contain shrink-0 bg-transparent border-0"
            />
            <span>
              Extrator <span className="text-sap-600 dark:text-sky-400">SU53</span>
            </span>
          </a>

          <nav
            aria-label="Navegação de módulos"
            className="flex items-center p-1 bg-slate-100/90 dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700/80 rounded-full text-xs font-medium text-slate-600 dark:text-slate-300"
          >
            <button
              type="button"
              onClick={() => setActiveModule('su53')}
              aria-current={activeModule === 'su53' ? 'page' : undefined}
              className={`px-3 sm:px-4 py-1.5 rounded-full transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                activeModule === 'su53'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xs font-semibold'
                  : 'hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5 text-sap-600 dark:text-sky-400" aria-hidden="true" />
              <span>Extrator SU53</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveModule('grc')}
              aria-current={activeModule === 'grc' ? 'page' : undefined}
              className={`px-3 sm:px-4 py-1.5 rounded-full transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                activeModule === 'grc'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xs font-semibold'
                  : 'hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5 text-sap-600 dark:text-sky-400" aria-hidden="true" />
              <span>Monitoramento GRC</span>
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Ativar modo claro' : 'Ativar modo escuro'}
              title={theme === 'dark' ? 'Ativar modo claro' : 'Ativar modo escuro'}
              aria-pressed={theme === 'dark'}
              className="min-h-[38px] px-3 py-1.5 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200/90 dark:border-slate-700 shadow-2xs text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sap-500"
            >
              {theme === 'dark' ? (
                <Sun className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
              ) : (
                <Moon className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">
                {theme === 'dark' ? 'Claro' : 'Escuro'}
              </span>
            </button>
          </div>
        </div>
      </header>

      {activeModule === 'su53' ? (
        <Su53ExtractorView embedded />
      ) : (
        <Suspense
          fallback={
            <main className="flex-grow max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-12 text-center text-sm text-slate-500 dark:text-slate-400">
              Carregando Monitoramento GRC...
            </main>
          }
        >
          <GrcMonitoringView />
        </Suspense>
      )}

      <OfflineIndicator />
    </div>
  );
}
