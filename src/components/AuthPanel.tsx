import React, { useState } from 'react';
import {
  User,
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  reload,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { CheckCircle2, Mail, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { auth } from '../firebase';

interface AuthPanelProps {
  currentUser: User | null;
  onClose?: () => void;
  onAuthenticated: () => void;
}

export const AuthPanel: React.FC<AuthPanelProps> = ({
  currentUser,
  onClose,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [fullName, setFullName] = useState('');
  const [gradeOrDept, setGradeOrDept] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setLoading(true);
    try {
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
      onAuthenticated();
      onClose?.();
    } catch (err: unknown) {
      const code = (err as { code?: string }).code;
      if (code === 'auth/popup-closed-by-user') {
        setErrorMsg('Sign-in popup was closed before completing.');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Google sign-in failed.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    setLoading(true);

    try {
      if (mode === 'signup') {
        try {
          localStorage.setItem(
            'campusfind_pending_signup',
            JSON.stringify({
              displayName: fullName.trim(),
              gradeOrDept: gradeOrDept.trim(),
            })
          );
        } catch {
          // Ignore storage errors
        }
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        if (fullName.trim()) {
          await updateProfile(cred.user, { displayName: fullName.trim() });
        }
        await sendEmailVerification(cred.user);
        setInfoMsg(
          `Verification email sent to ${cred.user.email}. Click the link in your inbox, then press "Check Verification Status" below.`
        );
      } else {
        const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
        if (cred.user.emailVerified) {
          onAuthenticated();
          onClose?.();
        } else {
          setInfoMsg(
            'Your email address is not verified yet. Check your inbox or request a new verification link below.'
          );
        }
      }
    } catch (err: unknown) {
      const code = (err as { code?: string }).code || '';
      if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
        setErrorMsg(
          'Email/Password sign-in is not yet enabled in Firebase Console (Authentication → Sign-in method → Email/Password). Use "Continue with Google" below for instant verified access, or enable Email/Password in Firebase Console.'
        );
      } else if (code === 'auth/email-already-in-use') {
        setErrorMsg('An account with this email already exists. Try signing in instead.');
      } else if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
        setErrorMsg('Invalid email or password. Please check your credentials.');
      } else if (code === 'auth/weak-password') {
        setErrorMsg('Password must be at least 6 characters long.');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Authentication failed.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleResendVerification = async () => {
    if (!currentUser) return;
    setErrorMsg(null);
    setLoading(true);
    try {
      await sendEmailVerification(currentUser);
      setInfoMsg(`Verification link re-sent to ${currentUser.email}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not resend verification email.');
    } finally {
      setLoading(false);
    }
  };

  const handleRefreshVerification = async () => {
    if (!currentUser) return;
    setErrorMsg(null);
    setLoading(true);
    try {
      await reload(currentUser);
      if (auth.currentUser?.emailVerified) {
        await auth.currentUser.getIdToken(true);
        onAuthenticated();
        onClose?.();
      } else {
        setInfoMsg('Email is still unverified. Please open the verification link sent to your inbox.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not refresh account status.');
    } finally {
      setLoading(false);
    }
  };

  if (currentUser && !currentUser.emailVerified) {
    return (
      <div className="liquid-glass-elevated rounded-2xl p-6 max-w-md w-full space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center text-amber-700 dark:text-amber-300">
              <Mail className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                Verify Your School Email
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">{currentUser.email}</p>
            </div>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close verification panel"
              className="p-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          To keep campus lost-and-found posts and pickup claims secure, please verify your email address before posting or claiming items.
        </p>

        {infoMsg && (
          <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/30 text-xs text-blue-900 dark:text-blue-200">
            {infoMsg}
          </div>
        )}
        {errorMsg && (
          <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-800 dark:text-red-300">
            {errorMsg}
          </div>
        )}

        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            disabled={loading}
            onClick={handleRefreshVerification}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-600 rounded-xl hover:bg-blue-700 disabled:opacity-50 transition-colors"
          >
            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
            {loading ? 'Checking...' : 'Check Verification Status'}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={handleResendVerification}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white/60 dark:bg-white/10 border border-slate-200/80 dark:border-white/10 rounded-xl hover:bg-white/80 dark:hover:bg-white/15 disabled:opacity-50 transition-colors"
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            Resend Verification Email
          </button>
          <button
            type="button"
            onClick={() => signOut(auth)}
            className="w-full px-4 py-2 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
          >
            Sign out and use another account
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="liquid-glass-elevated rounded-2xl p-6 max-w-md w-full space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            {mode === 'login' ? 'Sign in to CampusFind' : 'Create Student Account'}
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Verified accounts can post items, receive match alerts, and claim returns.
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="p-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 gap-1 p-1 bg-slate-200/70 dark:bg-slate-950/60 border border-slate-200/70 dark:border-white/10 rounded-xl">
        <button
          type="button"
          onClick={() => {
            setMode('login');
            setErrorMsg(null);
          }}
          className={`py-2 text-sm font-medium rounded-lg transition-colors ${
            mode === 'login'
              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          Log In
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('signup');
            setErrorMsg(null);
          }}
          className={`py-2 text-sm font-medium rounded-lg transition-colors ${
            mode === 'signup'
              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          Sign Up
        </button>
      </div>

      <button
        type="button"
        disabled={loading}
        onClick={handleGoogleSignIn}
        className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-medium text-slate-800 dark:text-slate-100 bg-white/75 dark:bg-white/10 border border-slate-300/80 dark:border-white/15 rounded-xl hover:bg-white dark:hover:bg-white/15 disabled:opacity-50 transition-colors"
      >
        <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
        Continue with School Google Account
      </button>

      <div className="relative flex items-center">
        <div className="flex-grow border-t border-slate-200/80 dark:border-white/10" />
        <span className="mx-3 text-xs text-slate-400 dark:text-slate-500">or with school email</span>
        <div className="flex-grow border-t border-slate-200/80 dark:border-white/10" />
      </div>

      <form onSubmit={handleEmailAuth} className="space-y-3.5">
        {mode === 'signup' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="auth-fullname" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Full Name
              </label>
              <input
                id="auth-fullname"
                type="text"
                required
                maxLength={80}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Jordan Lee"
                className="w-full px-3 py-2 text-sm bg-white/80 dark:bg-slate-950/60 text-slate-900 dark:text-slate-100 border border-slate-300/80 dark:border-white/15 rounded-xl focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label htmlFor="auth-grade" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Grade / Department
              </label>
              <input
                id="auth-grade"
                type="text"
                maxLength={60}
                value={gradeOrDept}
                onChange={(e) => setGradeOrDept(e.target.value)}
                placeholder="Grade 11 / Science"
                className="w-full px-3 py-2 text-sm bg-white/80 dark:bg-slate-950/60 text-slate-900 dark:text-slate-100 border border-slate-300/80 dark:border-white/15 rounded-xl focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>
        )}

        <div>
          <label htmlFor="auth-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            School Email
          </label>
          <input
            id="auth-email"
            type="email"
            required
            maxLength={160}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="student@oakridge.edu"
            className="w-full px-3 py-2 text-sm bg-white/80 dark:bg-slate-950/60 text-slate-900 dark:text-slate-100 border border-slate-300/80 dark:border-white/15 rounded-xl focus:outline-none focus:border-blue-500"
          />
        </div>

        <div>
          <label htmlFor="auth-password" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            Password
          </label>
          <input
            id="auth-password"
            type="password"
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="At least 6 characters"
            className="w-full px-3 py-2 text-sm bg-white/80 dark:bg-slate-950/60 text-slate-900 dark:text-slate-100 border border-slate-300/80 dark:border-white/15 rounded-xl focus:outline-none focus:border-blue-500"
          />
        </div>

        {infoMsg && (
          <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/30 text-xs text-blue-900 dark:text-blue-200">
            {infoMsg}
          </div>
        )}
        {errorMsg && (
          <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-800 dark:text-red-300">
            {errorMsg}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="w-full px-4 py-2.5 text-sm font-medium text-white bg-slate-900 dark:bg-blue-600 rounded-xl hover:bg-slate-800 dark:hover:bg-blue-500 disabled:opacity-50 transition-colors"
        >
          {loading
            ? 'Processing...'
            : mode === 'login'
              ? 'Log In with Email'
              : 'Create Account & Send Verification'}
        </button>
      </form>
    </div>
  );
};
