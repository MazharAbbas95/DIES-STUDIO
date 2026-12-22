import React, { useEffect, useState } from 'react';
import { LogOut, Moon, Save, Sun } from 'lucide-react';
import { ModuleHeader } from '../components/common/ModuleHeader';
import { useAuth } from '../context/AuthContext';
import { useWorkspace } from '../context/WorkspaceContext';
import type { OutputFormat } from '../types/dies';

export function Settings() {
  const { user, profile, savePreferences, logout } = useAuth();
  const { theme, setTheme, setOutputFormat, setJpegQuality, notify } = useWorkspace();

  const [displayName, setDisplayName] = useState(profile?.displayName || user?.displayName || '');
  const [format, setFormat] = useState<OutputFormat>(profile?.defaultExportFormat || 'png');
  const [quality, setQuality] = useState(profile?.defaultJpegQuality || 92);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName);
      setFormat(profile.defaultExportFormat);
      setQuality(profile.defaultJpegQuality);
    }
  }, [profile]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await savePreferences({
        displayName: displayName.trim() || 'DIES User',
        defaultExportFormat: format,
        defaultJpegQuality: quality,
        theme,
      });
      setOutputFormat(format);
      setJpegQuality(quality);
      notify('success', 'Settings saved', 'Workspace preferences updated.');
    } catch {
      notify('error', 'Failed to save settings', 'Verify your email and try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-5">
      <ModuleHeader
        title="Settings"
        description="Manage your user profile, default image export settings, and appearance preferences."
      />

      <form
        onSubmit={handleSave}
        className="space-y-5 rounded-2xl border border-[#DFE3EA] bg-white p-6 dark:border-[#262B36] dark:bg-[#171A21]"
      >
        <div>
          <label className="mb-1 block text-xs font-medium text-[#2A303C] dark:text-[#D5DAE2]">
            Display Name
          </label>
          <input
            type="text"
            required
            maxLength={100}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="w-full rounded-xl border border-[#DCE0E8] bg-[#F8F9FB] px-3.5 py-2 text-sm text-[#14171F] outline-none focus:border-[#4F5CEB] focus:bg-white dark:border-[#2E3442] dark:bg-[#1E222B] dark:text-[#F1F3F7]"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[#2A303C] dark:text-[#D5DAE2]">
            Account Email
          </label>
          <input
            type="email"
            disabled
            value={user?.email || ''}
            className="w-full rounded-xl border border-[#ECEEF2] bg-[#F1F3F6] px-3.5 py-2 text-sm text-[#5C6370] dark:border-[#262B36] dark:bg-[#12151C] dark:text-[#8E96A4]"
          />
          <p className="mt-1 text-[11px] text-[#666D7A] dark:text-[#9CA3AF]">
            Email verification status: {user?.emailVerified ? 'Verified' : 'Pending verification'}
          </p>
        </div>

        <div className="border-t border-[#ECEEF2] pt-4 dark:border-[#262B36]">
          <label className="mb-2 block text-xs font-semibold text-[#14171F] dark:text-[#F1F3F7]">
            Default Export Format
          </label>
          <div className="flex gap-1.5 rounded-xl bg-[#F1F3F6] p-1 dark:bg-[#222732]">
            {(['png', 'jpeg', 'webp'] as OutputFormat[]).map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => setFormat(fmt)}
                className={`flex-1 rounded-lg py-1.5 text-xs font-medium uppercase ${
                  format === fmt
                    ? 'bg-white text-[#14171F] shadow-sm dark:bg-[#323846] dark:text-white'
                    : 'text-[#5C6370] dark:text-[#9CA3AF]'
                }`}
              >
                {fmt}
              </button>
            ))}
          </div>
          <div className="mt-3 flex items-center gap-3">
            <span className="text-xs text-[#5C6370] dark:text-[#9CA3AF]">Default JPEG/WebP Quality</span>
            <input
              type="range"
              min={50}
              max={100}
              value={quality}
              onChange={(e) => setQuality(Number(e.target.value))}
              className="dies-slider flex-1"
            />
            <span className="w-10 text-right font-mono text-xs tabular-nums">{quality}%</span>
          </div>
        </div>

        <div className="border-t border-[#ECEEF2] pt-4 dark:border-[#262B36]">
          <label className="mb-2 block text-xs font-semibold text-[#14171F] dark:text-[#F1F3F7]">
            Appearance
          </label>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setTheme('light')}
              className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-medium ${
                theme === 'light'
                  ? 'border-[#4F5CEB] bg-[#F0F2FD] text-[#4F5CEB]'
                  : 'border-[#DCE0E8] text-[#5C6370] dark:border-[#2E3442] dark:text-[#9CA3AF]'
              }`}
            >
              <Sun className="h-3.5 w-3.5" />
              Light
            </button>
            <button
              type="button"
              onClick={() => setTheme('dark')}
              className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-medium ${
                theme === 'dark'
                  ? 'border-[#4F5CEB] bg-[#4F5CEB]/15 text-[#8B95F6]'
                  : 'border-[#DCE0E8] text-[#5C6370] dark:border-[#2E3442] dark:text-[#9CA3AF]'
              }`}
            >
              <Moon className="h-3.5 w-3.5" />
              Dark
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-[#ECEEF2] pt-4 dark:border-[#262B36]">
          <button
            type="button"
            onClick={() => void logout()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCE0E8] px-3.5 py-2 text-xs font-medium text-[#5C6370] hover:border-red-200 hover:bg-red-50 hover:text-red-600 dark:border-[#2E3442] dark:text-[#9CA3AF]"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#4F5CEB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#404CD6] disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Saving...' : 'Save Preferences'}
          </button>
        </div>
      </form>
    </div>
  );
}
