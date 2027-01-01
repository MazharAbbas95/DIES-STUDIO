import React, { useRef } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  Binary,
  Crop,
  Focus,
  Minimize2,
  History,
  Layers,
  LayoutDashboard,
  LogOut,
  Palette,
  PanelLeftClose,
  Plus,
  ScanLine,
  Settings,
  SlidersHorizontal,
  Waves,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useWorkspace } from '../../context/WorkspaceContext';

export const NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/studio', label: 'Enhancement Studio', icon: SlidersHorizontal },
  { to: '/histogram', label: 'Histogram Processing', icon: BarChart3 },
  { to: '/denoising', label: 'Noise Reduction', icon: Waves },
  { to: '/sharpening', label: 'Image Sharpening', icon: Focus },
  { to: '/edge-detection', label: 'Edge Detection', icon: ScanLine },
  { to: '/segmentation', label: 'Image Segmentation', icon: Binary },
  { to: '/color', label: 'Color Processing', icon: Palette },
  { to: '/transformations', label: 'Transformations', icon: Crop },
  { to: '/analysis', label: 'Image Analysis', icon: Activity },
  { to: '/batch', label: 'Batch Processing', icon: Layers },
  { to: '/compression', label: 'Image Compression', icon: Minimize2 },
  { to: '/history', label: 'Processing History', icon: History },
  { to: '/settings', label: 'Settings', icon: Settings },
];

interface SidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({ collapsed, onToggleCollapse, mobileOpen, onCloseMobile }: SidebarProps) {
  const { user, profile, logout } = useAuth();
  const { samples, loadSample, loadFile, sourceFile } = useWorkspace();
  const location = useLocation();
  const navigate = useNavigate();
  const hiddenInputRef = useRef<HTMLInputElement>(null);

  const openSample = async (sample: (typeof samples)[number]) => {
    await loadSample(sample);
    const nonEditorRoutes = ['/dashboard', '/history', '/settings', '/batch'];
    if (nonEditorRoutes.some((r) => location.pathname.startsWith(r))) {
      navigate('/studio');
      onCloseMobile();
    }
  };

  const displayName = profile?.displayName || user?.displayName || user?.email?.split('@')[0] || 'DIES User';
  const initials = displayName
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const content = (
    <aside
      className={`flex h-full flex-col gap-3 p-3 transition-all duration-150 ${
        collapsed ? 'w-[76px]' : 'w-[258px]'
      }`}
    >
      {/* Brand Block */}
      <div className="flex items-start justify-between gap-2 px-1.5 pt-1">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#4F5CEB] text-white shadow-sm">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="3" y="3" width="18" height="18" rx="4" />
              <path d="M12 3v18" strokeOpacity="0.65" />
              <circle cx="8" cy="12" r="2" fill="currentColor" stroke="none" />
              <path d="M15 9l3 3-3 3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <p className="truncate text-base font-bold tracking-tight text-[#14171F] dark:text-[#F1F3F7]">
                DIES Studio
              </p>
              <p className="truncate text-[11px] text-[#666D7A] dark:text-[#9CA3AF]">
                Digital Image Processing Lab
              </p>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={mobileOpen ? onCloseMobile : onToggleCollapse}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#666D7A] transition-colors hover:bg-white/70 hover:text-[#14171F] dark:text-[#9CA3AF] dark:hover:bg-[#222732] dark:hover:text-white"
        >
          {mobileOpen ? <X className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
        </button>
      </div>

      {/* Navigation Card matching the reference screenshot */}
      <nav className="flex-1 overflow-y-auto rounded-2xl border border-[#DFE3EA] bg-[#F5F6F8] p-2 dark:border-[#262B36] dark:bg-[#151820]">
        {!collapsed && (
          <p className="px-2.5 pt-1 pb-2 text-[11px] font-medium text-[#7A8291] dark:text-[#848D9C]">
            Image Processing Tools
          </p>
        )}
        <div className="space-y-0.5">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              onClick={onCloseMobile}
              title={collapsed ? label : undefined}
              className={({ isActive }) =>
                `group flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13px] transition-all duration-150 ${
                  collapsed ? 'justify-center' : ''
                } ${
                  isActive
                    ? 'bg-white font-semibold text-[#14171F] shadow-[0_1px_3px_rgba(15,23,42,0.08)] dark:bg-[#222732] dark:text-white'
                    : 'font-medium text-[#4F5665] hover:bg-white/60 hover:text-[#14171F] dark:text-[#A3AAB7] dark:hover:bg-[#1C2029] dark:hover:text-white'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      isActive ? 'text-[#4F5CEB]' : 'text-[#6E7585] group-hover:text-[#14171F] dark:text-[#8E96A4] dark:group-hover:text-white'
                    }`}
                  />
                  {!collapsed && <span className="truncate whitespace-nowrap">{label}</span>}
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>

      {/* Fanned Sample Picker Card (inspired directly by PixorAI reference) */}
      {!collapsed && samples.length > 0 && (
        <div className="rounded-2xl border border-[#DFE3EA] bg-[#F5F6F8] p-3 dark:border-[#262B36] dark:bg-[#151820]">
          <p className="text-xs font-semibold text-[#14171F] dark:text-[#F1F3F7]">{sourceFile ? 'Try a sample instead' : 'No image yet?'}</p>
          <p className="text-[11px] text-[#666D7A] dark:text-[#9CA3AF]">Try a calibrated sample</p>
          <div className="mt-3 flex items-center gap-2">
            <div className="flex items-center -space-x-2">
              {samples.slice(0, 3).map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => void openSample(s)}
                  title={`Load ${s.title}`}
                  style={{
                    transform: `rotate(${idx === 0 ? -8 : idx === 1 ? 0 : 8}deg)`,
                  }}
                  className="h-11 w-11 overflow-hidden rounded-xl border-2 border-white shadow-sm transition-transform duration-150 hover:z-10 hover:scale-110 hover:rotate-0 dark:border-[#151820]"
                >
                  <img
                    src={s.url}
                    alt={s.title}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => hiddenInputRef.current?.click()}
              title="Upload your own image"
              className="ml-auto flex h-10 w-10 items-center justify-center rounded-xl border border-[#DCE0E8] bg-white text-[#4F5665] transition-colors hover:border-[#4F5CEB] hover:text-[#4F5CEB] dark:border-[#2C3240] dark:bg-[#1E222B] dark:text-[#D5DAE2]"
            >
              <Plus className="h-4 w-4" />
            </button>
            <input
              ref={hiddenInputRef}
              type="file"
              accept="image/jpeg,image/jpg,image/png,image/webp"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.[0]) void loadFile(e.target.files[0]);
                e.target.value = '';
              }}
            />
          </div>
        </div>
      )}

      {/* User Profile Card */}
      <div className="flex items-center gap-2.5 rounded-2xl border border-[#DFE3EA] bg-[#F5F6F8] p-2.5 dark:border-[#262B36] dark:bg-[#151820]">
        {user?.photoURL ? (
          <img
            src={user.photoURL}
            alt={displayName}
            referrerPolicy="no-referrer"
            className="h-9 w-9 shrink-0 rounded-xl object-cover"
          />
        ) : (
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#4F5CEB] text-xs font-semibold text-white">
            {initials}
          </div>
        )}
        {!collapsed && (
          <>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-[#14171F] dark:text-[#F1F3F7]">
                {displayName}
              </p>
              <p className="truncate text-[11px] text-[#666D7A] dark:text-[#9CA3AF]">
                {user?.email || 'Authenticated'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void logout()}
              title="Sign out"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#666D7A] transition-colors hover:bg-white hover:text-red-600 dark:text-[#9CA3AF] dark:hover:bg-[#222732] dark:hover:text-red-400"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </>
        )}
      </div>
    </aside>
  );

  return (
    <>
      <div className="hidden h-screen shrink-0 lg:block">{content}</div>
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="fixed inset-0 bg-black/35" onClick={onCloseMobile} />
          <div className="relative z-50 h-full bg-[#ECEEF2] shadow-xl dark:bg-[#0E1015]">
            {content}
          </div>
        </div>
      )}
    </>
  );
}
