import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { auth, googleProvider } from '../services/firebase';
import { getOrCreateUserProfile, updateUserProfileSettings } from '../services/firestoreService';
import type { OutputFormat, UserProfile } from '../types/dies';

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  authReady: boolean;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (name: string, email: string, password: string) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  resendVerification: () => Promise<void>;
  refreshUser: () => Promise<void>;
  logout: () => Promise<void>;
  savePreferences: (
    updates: Partial<Pick<UserProfile, 'displayName' | 'defaultExportFormat' | 'defaultJpegQuality' | 'theme'>>
  ) => Promise<void>;
  defaultExportFormat: OutputFormat;
  defaultJpegQuality: number;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function formatAuthError(error: unknown): string {
  const code = (error as { code?: string })?.code || '';
  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'Sign-in popup was closed before completing.';
    case 'auth/popup-blocked':
      return 'Sign-in popup was blocked by your browser. Please allow popups for this site.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email address or password.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists.';
    case 'auth/weak-password':
      return 'Password should be at least 6 characters long.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not yet enabled in the Firebase Console. Use Google Sign-In or enable Email/Password under Authentication → Sign-in method.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized for sign-in in Firebase Console. Please contact the administrator or add the preview domain under Authentication → Settings.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment before trying again.';
    default:
      return error instanceof Error ? error.message : 'Authentication failed. Please try again.';
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const loadProfile = useCallback(async (firebaseUser: User | null) => {
    if (!firebaseUser || !firebaseUser.emailVerified) {
      setProfile(null);
      return;
    }
    try {
      const p = await getOrCreateUserProfile();
      setProfile(p);
    } catch {
      // Errors logged via handleFirestoreError; keep user logged in
      setProfile({
        uid: firebaseUser.uid,
        displayName: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'User',
        email: firebaseUser.email || '',
        photoURL: firebaseUser.photoURL || undefined,
        defaultExportFormat: 'png',
        defaultJpegQuality: 92,
        theme: 'light',
      });
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      await loadProfile(nextUser);
      setAuthReady(true);
    });
    return unsub;
  }, [loadProfile]);

  const signInWithGoogle = useCallback(async () => {
    await signInWithPopup(auth, googleProvider);
  }, []);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    await signInWithEmailAndPassword(auth, email.trim(), password);
  }, []);

  const registerWithEmail = useCallback(async (name: string, email: string, password: string) => {
    const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
    if (name.trim()) {
      await updateProfile(cred.user, { displayName: name.trim().slice(0, 100) });
    }
    await sendEmailVerification(cred.user);
  }, []);

  const resetPassword = useCallback(async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  }, []);

  const resendVerification = useCallback(async () => {
    if (auth.currentUser) {
      await sendEmailVerification(auth.currentUser);
    }
  }, []);

  const refreshUser = useCallback(async () => {
    if (auth.currentUser) {
      await auth.currentUser.reload();
      const refreshed = auth.currentUser;
      setUser(refreshed);
      await loadProfile(refreshed);
    }
  }, [loadProfile]);

  const logout = useCallback(async () => {
    await signOut(auth);
    setProfile(null);
  }, []);

  const savePreferences = useCallback(
    async (
      updates: Partial<Pick<UserProfile, 'displayName' | 'defaultExportFormat' | 'defaultJpegQuality' | 'theme'>>
    ) => {
      const current = auth.currentUser;
      setProfile((prev) => {
        if (prev) return { ...prev, ...updates };
        if (!current) return prev;
        return {
          uid: current.uid,
          displayName: updates.displayName || current.displayName || current.email?.split('@')[0] || 'DIES User',
          email: current.email || '',
          photoURL: current.photoURL || undefined,
          defaultExportFormat: updates.defaultExportFormat || 'png',
          defaultJpegQuality: updates.defaultJpegQuality || 92,
          theme: updates.theme || 'light',
        };
      });
      if (current?.emailVerified) {
        await updateUserProfileSettings(updates);
      }
      if (typeof updates.displayName === 'string' && current) {
        await updateProfile(current, { displayName: updates.displayName });
      }
    },
    []
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        authReady,
        signInWithGoogle,
        signInWithEmail,
        registerWithEmail,
        resetPassword,
        resendVerification,
        refreshUser,
        logout,
        savePreferences,
        defaultExportFormat: profile?.defaultExportFormat || 'png',
        defaultJpegQuality: profile?.defaultJpegQuality || 92,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
