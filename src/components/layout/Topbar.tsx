import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Bell, History, Menu, Moon, Search, Settings, Sun } from 'lucide-react';
import { NAV_ITEMS } from './Sidebar';
import { useWorkspace } from '../../context/WorkspaceContext';

interface TopbarProps {
  onOpenMobileMenu: () => void;
}

export function Topbar({ onOpenMobileMenu }: TopbarProps) {
  const { theme, toggleTheme, recentNotifications, clearNotifications } = useWorkspace();
  const navigate = useNavigate();
  const location = useLocation();
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const currentItem = NAV_ITEMS.find((n) => location.pathname.startsWith(n.to));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return NAV_ITEMS;
    return NAV_ITEMS.filter((item) => item.label.toLowerCase().includes(q));
  }, [query]);

  return (
    <header className="sticky top-0 z-30 flex items-center justify-between gap-4 px-4 py-3 lg:px-5">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#DFE3EA] bg-white text-[#4F5665] lg:hidden dark:border-[#262B36] dark:bg-[#171A21] dark:text-[#D5DAE2]"
        >
          <Menu className="h-4 w-4" />
        </button>

        {/* Search Input with Command-K Shortcut */}
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#7A8291]" />
          <input
            ref={searchInputRef}
            type="text"
            value={query}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setTimeout(() => setSearchFocused(false), 160)}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tools & modules..."
            className="h-10 w-full rounded-xl border border-[#DFE3EA] bg-[#F5F6F8] pr-14 pl-9 text-sm text-[#14171F] placeholder-[#7A8291] outline-none transition-colors focus:border-[#4F5CEB] focus:bg-white dark:border-[#262B36] dark:bg-[#151820] dark:text-[#F1F3F7] dark:focus:bg-[#1B1F29]"
          />
          <kbd className="pointer-events-none absolute top-1/2 right-2.5 hidden -translate-y-1/2 rounded-md border border-[#DFE3EA] bg-white px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#666D7A] sm:inline dark:border-[#2C3240] dark:bg-[#222732] dark:text-[#9CA3AF]">
            ⌘K
          </kbd>

          {searchFocused && (
            <div className="absolute top-12 left-0 z-40 w-full overflow-hidden rounded-xl border border-[#DFE3EA] bg-white py-1 shadow-lg dark:border-[#262B36] dark:bg-[#171A21]">
              {filtered.length === 0 ? (
                <p className="px-3 py-2.5 text-xs text-[#666D7A] dark:text-[#9CA3AF]">
                  No matching tools found.
                </p>
              ) : (
                filtered.slice(0, 7).map(({ to, label, icon: Icon }) => (
                  <button
                    key={to}
                    type="button"
                    onMouseDown={() => {
                      navigate(to);
                      setQuery('');
                      setSearchFocused(false);
                    }}
                    className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs font-medium text-[#2A303C] transition-colors hover:bg-[#F3F5F9] dark:text-[#D5DAE2] dark:hover:bg-[#222732]"
                  >
                    <Icon className="h-3.5 w-3.5 text-[#4F5CEB]" />
                    {label}
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        <span className="hidden truncate text-sm font-medium text-[#5C6370] xl:inline dark:text-[#9CA3AF]">
          {currentItem?.label || 'Workspace'}
        </span>
      </div>

      {/* Right Icon Utility Cluster matching PixorAI screenshot */}
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={toggleTheme}
          title={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
          aria-label="Toggle color theme"
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#DFE3EA] bg-white text-[#4F5665] shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors hover:text-[#14171F] dark:border-[#262B36] dark:bg-[#171A21] dark:text-[#D5DAE2] dark:hover:text-white"
        >
          {theme === 'light' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>

        <button
          type="button"
          onClick={() => navigate('/settings')}
          title="Settings"
          aria-label="Open settings"
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#DFE3EA] bg-[#F5F6F8] text-[#4F5665] transition-colors hover:bg-white hover:text-[#14171F] dark:border-[#262B36] dark:bg-[#151820] dark:text-[#C4CAD4] dark:hover:bg-[#1E222B] dark:hover:text-white"
        >
          <Settings className="h-4 w-4" />
        </button>

        <div className="relative">
          <button
            type="button"
            onClick={() => setNotifOpen((o) => !o)}
            title="Recent activity"
            aria-label="View notifications"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#DFE3EA] bg-[#F5F6F8] text-[#4F5665] transition-colors hover:bg-white hover:text-[#14171F] dark:border-[#262B36] dark:bg-[#151820] dark:text-[#C4CAD4] dark:hover:bg-[#1E222B] dark:hover:text-white"
          >
            <Bell className="h-4 w-4" />
          </button>

          {notifOpen && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setNotifOpen(false)} />
              <div className="absolute top-11 right-0 z-40 w-72 overflow-hidden rounded-2xl border border-[#DFE3EA] bg-white shadow-xl dark:border-[#262B36] dark:bg-[#171A21]">
                <div className="flex items-center justify-between border-b border-[#ECEEF2] px-3.5 py-2.5 dark:border-[#262B36]">
                  <p className="text-xs font-semibold text-[#14171F] dark:text-[#F1F3F7]">
                    Activity
                  </p>
                  {recentNotifications.length > 0 && (
                    <button
                      type="button"
                      onClick={clearNotifications}
                      className="text-[11px] font-medium text-[#4F5CEB] hover:underline"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <div className="max-h-64 overflow-y-auto p-2">
                  {recentNotifications.length === 0 ? (
                    <p className="px-2 py-4 text-center text-xs text-[#666D7A] dark:text-[#9CA3AF]">
                      No recent processing events yet.
                    </p>
                  ) : (
                    recentNotifications.map((n) => (
                      <div
                        key={n.id}
                        className="rounded-lg px-2.5 py-2 text-xs hover:bg-[#F5F6F8] dark:hover:bg-[#222732]"
                      >
                        <p className="font-medium text-[#14171F] dark:text-[#F1F3F7]">{n.title}</p>
                        {n.message && (
                          <p className="mt-0.5 text-[11px] text-[#666D7A] dark:text-[#9CA3AF]">
                            {n.message}
                          </p>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => navigate('/history')}
          title="Processing history"
          aria-label="Open processing history"
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#DFE3EA] bg-[#F5F6F8] text-[#4F5665] transition-colors hover:bg-white hover:text-[#14171F] dark:border-[#262B36] dark:bg-[#151820] dark:text-[#C4CAD4] dark:hover:bg-[#1E222B] dark:hover:text-white"
        >
          <History className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
}
