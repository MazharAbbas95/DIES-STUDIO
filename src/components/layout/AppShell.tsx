import React, { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { MailCheck, RefreshCw } from 'lucide-react';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { ToastContainer } from '../common/ToastContainer';
import { ProcessingBanner } from '../common/ProcessingBanner';
import { useAuth } from '../../context/AuthContext';
import { useWorkspace } from '../../context/WorkspaceContext';

export function AppShell() {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const { user, resendVerification, refreshUser } = useAuth();
  const { notify, setProcessedResult } = useWorkspace();
  const location = useLocation();

  useEffect(() => {
    setProcessedResult(null);
  }, [location.pathname, setProcessedResult]);

  const needsVerification = user && !user.emailVerified;

  return (
    <div className="flex min-h-screen w-full bg-[#E8EAEE] text-[#14171F] dark:bg-[#0E1015] dark:text-[#F1F3F7]">
      <Sidebar
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed((c) => !c)}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar onOpenMobileMenu={() => setMobileOpen(true)} />

        {needsVerification && (
          <div className="mx-4 mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 lg:mx-5 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
            <div className="flex items-center gap-2">
              <MailCheck className="h-4 w-4 shrink-0" />
              <span>
                Verify your email ({user.email}) to sync processing history and saved presets to Firestore.
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  resendVerification()
                    .then(() => notify('success', 'Verification sent', 'Check your inbox for the link.'))
                    .catch(() => notify('error', 'Could not send', 'Wait a moment and try again.'));
                }}
                className="rounded-lg bg-amber-600 px-2.5 py-1 font-medium text-white hover:bg-amber-700"
              >
                Resend link
              </button>
              <button
                type="button"
                onClick={() => {
                  void refreshUser();
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1 font-medium text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100"
              >
                <RefreshCw className="h-3 w-3" />
                I verified
              </button>
            </div>
          </div>
        )}

        <ProcessingBanner />

        <main className="min-w-0 flex-1 px-4 pb-6 lg:px-5">
          <Outlet />
        </main>
      </div>

      <ToastContainer />
    </div>
  );
}
