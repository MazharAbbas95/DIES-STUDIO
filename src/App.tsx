import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { AuthProvider, useAuth } from './context/AuthContext';
import { WorkspaceProvider } from './context/WorkspaceContext';
import { AppShell } from './components/layout/AppShell';
import { Login, Register } from './pages/AuthPages';
import { Dashboard } from './pages/Dashboard';
import { EnhancementStudio } from './pages/EnhancementStudio';
import { HistogramProcessing } from './pages/HistogramProcessing';
import { NoiseReduction } from './pages/NoiseReduction';
import { Sharpening } from './pages/Sharpening';
import { EdgeDetection } from './pages/EdgeDetection';
import { Segmentation } from './pages/Segmentation';
import { ColorProcessing } from './pages/ColorProcessing';
import { Transformations } from './pages/Transformations';
import { ImageAnalysis } from './pages/ImageAnalysis';
import { BatchProcessing } from './pages/BatchProcessing';
import { History } from './pages/History';
import { Settings } from './pages/Settings';
import { ImageCompression } from './pages/ImageCompression';

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, authReady } = useAuth();

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#E8EAEE] dark:bg-[#0E1015]">
        <div className="flex flex-col items-center gap-3 text-sm text-[#5C6370] dark:text-[#9CA3AF]">
          <Loader2 className="h-6 w-6 animate-spin text-[#4F5CEB]" />
          <span>Loading DIES Studio...</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
}

function PublicOnlyRoute({ children }: { children: React.ReactNode }) {
  const { user, authReady } = useAuth();
  if (!authReady) return null;
  if (user) return <Navigate to="/studio" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <WorkspaceProvider>
          <BrowserRouter>
            <Routes>
              <Route
                path="/login"
                element={
                  <PublicOnlyRoute>
                    <Login />
                  </PublicOnlyRoute>
                }
              />
              <Route
                path="/register"
                element={
                  <PublicOnlyRoute>
                    <Register />
                  </PublicOnlyRoute>
                }
              />

              <Route
                element={
                  <ProtectedRoute>
                    <AppShell />
                  </ProtectedRoute>
                }
              >
                <Route path="/dashboard" element={<Dashboard />} />
                <Route path="/studio" element={<EnhancementStudio />} />
                <Route path="/histogram" element={<HistogramProcessing />} />
                <Route path="/denoising" element={<NoiseReduction />} />
                <Route path="/sharpening" element={<Sharpening />} />
                <Route path="/edge-detection" element={<EdgeDetection />} />
                <Route path="/segmentation" element={<Segmentation />} />
                <Route path="/color" element={<ColorProcessing />} />
                <Route path="/transformations" element={<Transformations />} />
                <Route path="/analysis" element={<ImageAnalysis />} />
                <Route path="/batch" element={<BatchProcessing />} />
                <Route path="/compression" element={<ImageCompression />} />
                <Route path="/history" element={<History />} />
                <Route path="/settings" element={<Settings />} />
                <Route path="/" element={<Navigate to="/studio" replace />} />
              </Route>

              <Route path="*" element={<Navigate to="/studio" replace />} />
            </Routes>
          </BrowserRouter>
        </WorkspaceProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
