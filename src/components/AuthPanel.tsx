import React, { useRef, useState } from 'react';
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
import { useAccessibleModal } from '../hooks/useAccessibleModal';
import { handleTablistKeyDown } from '../hooks/useTablistKeyboard';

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
  const panelRef = useRef<HTMLDivElement>(null);

  useAccessibleModal(panelRef, onClose);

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
          'Email and password sign-in is not turned on yet for this portal. Please choose "Continue with School Google Account" below.'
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

  const inputCls =
    'w-full min-h-[2.75rem] sm:min-h-[2.5rem] px-3 py-2 text-sm bg-white/95 dark:bg-slate-950/80 text-slate-900 dark:text-slate-100 placeholder:text-slate-600 dark:placeholder:text-slate-300 border border-slate-300 dark:border-white/20 rounded-xl focus:outline-none focus:border-blue-600';

  if (currentUser && !currentUser.emailVerified) {
    return (
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="verify-dialog-title"
        className="liquid-glass-elevated rounded-2xl p-5 sm:p-6 max-w-md w-full space-y-5 modal-scroll-safe"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center text-amber-800 dark:text-amber-300 shrink-0">
              <Mail className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 id="verify-dialog-title" className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                Verify Your School Email
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300 wrap-anywhere">{currentUser.email}</p>
            </div>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close verification dialog"
              className="min-w-[2.5rem] min-h-[2.5rem] flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white rounded-lg"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          )}
        </div>

        <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
          To keep campus lost-and-found posts and pickup claims secure, please verify your email address before posting or claiming items.
        </p>

        {infoMsg && (
          <div
            role="status"
            aria-live="polite"
            className="p-3 rounded-xl bg-blue-500/10 border border-blue-600/30 text-xs text-blue-950 dark:text-blue-100"
          >
            {infoMsg}
          </div>
        )}
        {errorMsg && (
          <div
            role="alert"
            aria-live="assertive"
            className="p-3 rounded-xl bg-red-500/10 border border-red-600/30 text-xs text-red-900 dark:text-red-200"
          >
            {errorMsg}
          </div>
        )}

        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            disabled={loading}
            onClick={handleRefreshVerification}
            className="w-full min-h-[2.75rem] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-700 rounded-xl hover:bg-blue-600 disabled:opacity-50 transition-colors"
          >
            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
            {loading ? 'Checking verification status...' : 'Check Verification Status'}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={handleResendVerification}
            className="w-full min-h-[2.75rem] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-800 dark:text-slate-100 bg-white/80 dark:bg-white/10 border border-slate-300 dark:border-white/15 rounded-xl hover:bg-white dark:hover:bg-white/15 disabled:opacity-50 transition-colors"
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            Resend Verification Email
          </button>
          <button
            type="button"
            onClick={() => signOut(auth)}
            className="w-full min-h-[2.5rem] px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white underline underline-offset-4"
          >
            Sign out and use another account
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={panelRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-dialog-title"
      className="liquid-glass-elevated rounded-2xl p-5 sm:p-6 max-w-md w-full space-y-5 modal-scroll-safe"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="auth-dialog-title" className="text-xl font-bold text-slate-900 dark:text-slate-100">
            {mode === 'login' ? 'Sign in to CampusFind' : 'Create Student Account'}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            Verified accounts can post items, receive match alerts, and claim returns.
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="min-w-[2.5rem] min-h-[2.5rem] flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white rounded-lg shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        )}
      </div>

      <div
        role="tablist"
        aria-label="Authentication mode"
        className="grid grid-cols-2 gap-1 p-1 bg-slate-200/80 dark:bg-slate-950/70 border border-slate-300/70 dark:border-white/15 rounded-xl"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'login'}
          tabIndex={mode === 'login' ? 0 : -1}
          onKeyDown={(e) =>
            handleTablistKeyDown(e, ['login', 'signup'] as const, mode, (next) => {
              setMode(next);
              setErrorMsg(null);
            })
          }
          onClick={() => {
            setMode('login');
            setErrorMsg(null);
          }}
          className={`min-h-[2.75rem] sm:min-h-[2.5rem] py-2 text-sm font-medium rounded-lg transition-colors ${
            mode === 'login'
              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
              : 'text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          Log In
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'signup'}
          tabIndex={mode === 'signup' ? 0 : -1}
          onKeyDown={(e) =>
            handleTablistKeyDown(e, ['login', 'signup'] as const, mode, (next) => {
              setMode(next);
              setErrorMsg(null);
            })
          }
          onClick={() => {
            setMode('signup');
            setErrorMsg(null);
          }}
          className={`min-h-[2.75rem] sm:min-h-[2.5rem] py-2 text-sm font-medium rounded-lg transition-colors ${
            mode === 'signup'
              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
              : 'text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          Sign Up
        </button>
      </div>

      <button
        type="button"
        disabled={loading}
        onClick={handleGoogleSignIn}
        className="w-full min-h-[2.75rem] inline-flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-medium text-slate-900 dark:text-slate-100 bg-white/85 dark:bg-white/10 border border-slate-300 dark:border-white/20 rounded-xl hover:bg-white dark:hover:bg-white/15 disabled:opacity-50 transition-colors"
      >
        <ShieldCheck className="w-4 h-4 text-blue-700 dark:text-blue-300" aria-hidden="true" />
        Continue with School Google Account
      </button>

      <div className="relative flex items-center" aria-hidden="true">
        <div className="flex-grow border-t border-slate-300/80 dark:border-white/15" />
        <span className="mx-3 text-xs text-slate-600 dark:text-slate-300">or with school email</span>
        <div className="flex-grow border-t border-slate-300/80 dark:border-white/15" />
      </div>

      <form onSubmit={handleEmailAuth} className="space-y-3.5" aria-busy={loading}>
        {mode === 'signup' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="auth-fullname" className="block text-xs font-medium text-slate-800 dark:text-slate-200 mb-1">
                Full Name <span className="text-slate-600 dark:text-slate-400">(required)</span>
              </label>
              <input
                id="auth-fullname"
                type="text"
                autoComplete="name"
                required
                maxLength={80}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Jordan Lee"
                className={inputCls}
              />
            </div>
            <div>
              <label htmlFor="auth-grade" className="block text-xs font-medium text-slate-800 dark:text-slate-200 mb-1">
                Grade / Department
              </label>
              <input
                id="auth-grade"
                type="text"
                maxLength={60}
                value={gradeOrDept}
                onChange={(e) => setGradeOrDept(e.target.value)}
                placeholder="Grade 11 / Science"
                className={inputCls}
              />
            </div>
          </div>
        )}

        <div>
          <label htmlFor="auth-email" className="block text-xs font-medium text-slate-800 dark:text-slate-200 mb-1">
            School Email <span className="text-slate-600 dark:text-slate-400">(required)</span>
          </label>
          <input
            id="auth-email"
            type="email"
            autoComplete="email"
            required
            maxLength={160}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="student@oakridge.edu"
            className={inputCls}
          />
        </div>

        <div>
          <label htmlFor="auth-password" className="block text-xs font-medium text-slate-800 dark:text-slate-200 mb-1">
            Password <span className="text-slate-600 dark:text-slate-400">(required)</span>
          </label>
          <input
            id="auth-password"
            type="password"
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="At least 6 characters"
            className={inputCls}
          />
        </div>

        {infoMsg && (
          <div
            role="status"
            aria-live="polite"
            className="p-3 rounded-xl bg-blue-500/10 border border-blue-600/30 text-xs text-blue-950 dark:text-blue-100"
          >
            {infoMsg}
          </div>
        )}
        {errorMsg && (
          <div
            role="alert"
            aria-live="assertive"
            className="p-3 rounded-xl bg-red-500/10 border border-red-600/30 text-xs text-red-900 dark:text-red-200"
          >
            {errorMsg}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="w-full min-h-[2.75rem] px-4 py-2.5 text-sm font-medium text-white bg-slate-900 dark:bg-blue-600 rounded-xl hover:bg-slate-800 dark:hover:bg-blue-500 disabled:opacity-50 transition-colors"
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
