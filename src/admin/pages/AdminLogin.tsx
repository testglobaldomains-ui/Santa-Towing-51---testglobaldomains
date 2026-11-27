import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import {
  Lock,
  Mail,
  KeyRound,
  Eye,
  EyeOff,
  ArrowRight,
  AlertCircle,
  HelpCircle,
  CheckCircle2,
  X,
  User,
  UserPlus,
  ShieldCheck,
  Briefcase,
} from 'lucide-react';
import {
  authenticate,
  registerAccount,
  isAuthenticated,
  initAuth,
  requestPasswordReset,
  hasRegisteredAdmin,
  type RegistrationRole,
} from '@/lib/auth';
import { useContent } from '@/hooks/useContent';
import SEO from '@/components/seo/SEO';
import { santaLogo } from '@/assets/images';
import { isValidAdminPath, sanitizeImageUrl } from '@/lib/security';

export default function AdminLogin() {
  const navigate = useNavigate();
  const location = useLocation();
  const logoUrl = useContent('global.logo.url', santaLogo);
  const brandName = useContent('global.brand.name', 'Santa Towing & Garage Services Ltd.');

  // Auth mode & form input states
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [selectedRole, setSelectedRole] = useState<RegistrationRole | null>(null);
  const [adminAlreadyExists, setAdminAlreadyExists] = useState<boolean>(false);
  const [checkingAdminStatus, setCheckingAdminStatus] = useState<boolean>(false);
  const [adminInviteCode, setAdminInviteCode] = useState<string>('');
  const [fullName, setFullName] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [confirmPassword, setConfirmPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState<boolean>(false);

  // Submission & feedback states
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string>('');
  const [showForgotPasswordModal, setShowForgotPasswordModal] = useState<boolean>(false);
  const [forgotPasswordSubmitted, setForgotPasswordSubmitted] = useState<boolean>(false);
  const [forgotSubmitting, setForgotSubmitting] = useState<boolean>(false);
  const [forgotError, setForgotError] = useState<string>('');
  const [forgotEmail, setForgotEmail] = useState<string>('');

  const safeLogoUrl = sanitizeImageUrl(logoUrl, santaLogo);

  // Target path user was trying to access, strictly validated to internal /admin routes
  const fromLocation = (location.state as any)?.from;
  const candidateFromPath = fromLocation
    ? `${fromLocation.pathname || '/admin'}${fromLocation.search || ''}${fromLocation.hash || ''}`
    : '/admin';
  const fromPath = isValidAdminPath(candidateFromPath) ? candidateFromPath : '/admin';

  useEffect(() => {
    let active = true;
    void initAuth().then(() => {
      if (active && isAuthenticated()) {
        navigate(fromPath, { replace: true });
      }
    });
    setCheckingAdminStatus(true);
    void hasRegisteredAdmin().then((exists) => {
      if (active) {
        setAdminAlreadyExists(exists);
        setCheckingAdminStatus(false);
      }
    });
    return () => {
      active = false;
    };
  }, [navigate, fromPath]);

  const switchMode = (nextMode: 'signin' | 'signup') => {
    if (nextMode === authMode) return;
    setAuthMode(nextMode);
    setSelectedRole(null);
    setAdminInviteCode('');
    setErrorMsg('');
    setSuccessMsg('');
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setShowConfirmPassword(false);
    if (nextMode === 'signup') {
      setCheckingAdminStatus(true);
      void hasRegisteredAdmin().then((exists) => {
        setAdminAlreadyExists(exists);
        setCheckingAdminStatus(false);
      });
    }
  };

  const handleSelectRole = (role: RegistrationRole) => {
    if (isSubmitting) return;
    setSelectedRole(role);
    setErrorMsg('');
    setSuccessMsg('');
    if (role === 'staff') {
      setAdminInviteCode('');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    setErrorMsg('');
    setSuccessMsg('');

    if (authMode === 'signup') {
      if (!selectedRole) {
        setErrorMsg('Please select either Administrator or Staff Portal before registering.');
        return;
      }
      if (selectedRole === 'admin' && adminAlreadyExists && !adminInviteCode.trim()) {
        setErrorMsg('Please enter an Administrator Invite Code from an existing administrator.');
        return;
      }
      if (fullName.trim().length < 2) {
        setErrorMsg('Please enter your full name (at least 2 characters).');
        return;
      }
    }

    if (!email.trim()) {
      setErrorMsg('Please enter your email address.');
      return;
    }

    if (!password) {
      setErrorMsg('Please enter your password.');
      return;
    }

    if (authMode === 'signup') {
      if (password.trim().length < 8) {
        setErrorMsg('Password must be at least 8 characters long.');
        return;
      }

      if (!confirmPassword) {
        setErrorMsg('Please confirm your password.');
        return;
      }

      if (password !== confirmPassword) {
        setErrorMsg('Password and confirm password do not match.');
        return;
      }
    }

    setIsSubmitting(true);
    try {
      if (authMode === 'signup') {
        const targetRole: RegistrationRole = selectedRole === 'admin' ? 'admin' : 'staff';
        const result = await registerAccount({
          name: fullName,
          email,
          password,
          role: targetRole,
          adminInviteCode: targetRole === 'admin' ? adminInviteCode : undefined,
        });
        if (result.success && result.user) {
          setSuccessMsg(
            result.user.role === 'admin'
              ? `Administrator account ready, ${result.user.name}! Redirecting to Admin Console...`
              : `Welcome to the Staff Portal, ${result.user.name}! Redirecting...`
          );
          setTimeout(() => {
            navigate(fromPath, { replace: true });
          }, 250);
        } else if (result.success && result.emailVerificationRequired) {
          setSuccessMsg(
            result.message ||
              'Account created! Please check your email to confirm your address, then sign in.'
          );
          setPassword('');
          setConfirmPassword('');
          setAdminInviteCode('');
        } else {
          setErrorMsg(
            result.error || 'Unable to create account. Please verify your details and try again.'
          );
        }
      } else {
        const result = await authenticate(email, password);
        if (result.success && result.user) {
          setSuccessMsg(
            result.user.role === 'admin'
              ? `Welcome, ${result.user.name}! Redirecting to Admin Console...`
              : `Welcome to the Staff Portal, ${result.user.name}! Redirecting...`
          );
          setTimeout(() => {
            navigate(fromPath, { replace: true });
          }, 250);
        } else {
          setErrorMsg(
            result.error || 'Invalid credentials. Please verify your email and password.'
          );
        }
      }
    } catch {
      setErrorMsg('An unexpected error occurred during authentication. Please retry.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleForgotPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!forgotEmail.trim() || forgotSubmitting) return;
    setForgotError('');
    setForgotSubmitting(true);
    try {
      const res = await requestPasswordReset(forgotEmail);
      if (res.success) {
        setForgotPasswordSubmitted(true);
      } else {
        setForgotError(res.error || 'Could not send password reset email. Please try again.');
      }
    } catch {
      setForgotError('An unexpected error occurred. Please try again.');
    } finally {
      setForgotSubmitting(false);
    }
  };

  return (
    <div className="relative overflow-hidden min-h-screen bg-slate-900 flex flex-col justify-center items-center p-4 sm:p-6 lg:p-8 antialiased">
      <SEO
        title="Admin Portal Login | Santa Towing"
        description="Admin portal login for Santa Towing Ghana."
        noindex={true}
      />

      {/* Background ambient decorative glow */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute -top-40 -left-40 w-96 h-96 bg-[#015557]/25 rounded-full blur-3xl" />
        <div className="absolute -bottom-40 -right-40 w-96 h-96 bg-[#d80000]/15 rounded-full blur-3xl" />
      </div>

      <div className="w-full max-w-md relative z-10">
        {/* Brand Lockup */}
        <div className="text-center mb-6">
          <Link to="/" className="inline-block transition-transform hover:scale-105 mb-3">
            <div className="bg-white p-2.5 rounded-xl shadow-lg inline-block border border-slate-700">
              <img
                src={safeLogoUrl}
                alt={brandName}
                className="h-10 w-auto object-contain"
                onError={(e) => {
                  (e.target as HTMLElement).style.display = 'none';
                }}
              />
            </div>
          </Link>
          <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight">
            Admin Management Console
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            {brandName}
          </p>
        </div>

        {/* Card Container */}
        <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden p-6 sm:p-8">
          {/* Header */}
          <div className="flex items-center gap-3 mb-5">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-[#015557] flex items-center justify-center shrink-0 shadow-xs border border-emerald-100">
              {authMode === 'signup' ? (
                <UserPlus className="w-5 h-5" />
              ) : (
                <Lock className="w-5 h-5" />
              )}
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900 leading-tight">
                {authMode === 'signup' ? 'Create Portal Account' : 'Sign In to Console'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {authMode === 'signup'
                  ? 'Select Administrator or Staff Portal to begin registration'
                  : 'Enter your Administrator or Staff Portal credentials to continue'}
              </p>
            </div>
          </div>

          {/* Mode Switcher Tabs */}
          <div
            role="tablist"
            aria-label="Authentication mode"
            className="grid grid-cols-2 gap-1.5 p-1 mb-5 rounded-xl bg-slate-100 border border-slate-200"
          >
            <button
              type="button"
              role="tab"
              aria-selected={authMode === 'signin'}
              onClick={() => switchMode('signin')}
              disabled={isSubmitting}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                authMode === 'signin'
                  ? 'bg-white text-[#015557] shadow-xs ring-1 ring-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={authMode === 'signup'}
              onClick={() => switchMode('signup')}
              disabled={isSubmitting}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                authMode === 'signup'
                  ? 'bg-white text-[#015557] shadow-xs ring-1 ring-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Create Account
            </button>
          </div>

          {/* Account Types: Informational in Sign-In, Required Selection Gate in Sign-Up */}
          {authMode === 'signin' ? (
            <div className="grid grid-cols-2 gap-2.5 mb-5">
              <div className="p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200">
                <div className="flex items-center justify-center text-xs font-bold text-[#015557]">
                  <span>Administrator</span>
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-amber-50/70 border border-amber-200">
                <div className="flex items-center justify-center text-xs font-bold text-amber-800">
                  <span>Staff Portal</span>
                </div>
              </div>
            </div>
          ) : (
            <div className="mb-5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  1. Choose Account Type
                </span>
                {selectedRole && (
                  <span className="text-[11px] font-semibold text-[#015557]">
                    {selectedRole === 'admin' ? 'Administrator selected' : 'Staff Portal selected'}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => handleSelectRole('admin')}
                  disabled={isSubmitting}
                  aria-pressed={selectedRole === 'admin'}
                  className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                    selectedRole === 'admin'
                      ? 'bg-emerald-50 border-[#015557] ring-2 ring-[#015557] shadow-xs'
                      : 'bg-emerald-50/50 border-emerald-200 hover:border-[#015557]'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#015557]">
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    <span>Administrator</span>
                  </div>
                  <p className="text-[11px] text-slate-600 mt-1 leading-snug">
                    Full access to all system settings &amp; controls
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectRole('staff')}
                  disabled={isSubmitting}
                  aria-pressed={selectedRole === 'staff'}
                  className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                    selectedRole === 'staff'
                      ? 'bg-amber-50 border-amber-600 ring-2 ring-amber-600 shadow-xs'
                      : 'bg-amber-50/50 border-amber-200 hover:border-amber-500'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-bold text-amber-800">
                    <Briefcase className="w-4 h-4 shrink-0" />
                    <span>Staff Portal</span>
                  </div>
                  <p className="text-[11px] text-slate-600 mt-1 leading-snug">
                    Instant login for operations, billing &amp; inventory
                  </p>
                </button>
              </div>
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-4">
            {errorMsg && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-[#d80000] flex items-start gap-2.5 animate-in fade-in"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="font-medium leading-relaxed">{errorMsg}</span>
              </div>
            )}

            {successMsg && (
              <div
                role="status"
                className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-start gap-2.5 animate-in fade-in"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                <span className="font-medium leading-relaxed">{successMsg}</span>
              </div>
            )}

            {authMode === 'signup' && !selectedRole ? (
              <div className="p-4 rounded-xl bg-slate-50 border border-dashed border-slate-300 text-center space-y-1">
                <p className="text-xs font-semibold text-slate-700">
                  Select an account type above to unlock registration
                </p>
                <p className="text-[11px] text-slate-500">
                  Choose <strong>Administrator</strong> for full system privileges or <strong>Staff Portal</strong> for immediate self-service staff access.
                </p>
              </div>
            ) : (
              <>
                {authMode === 'signup' && selectedRole && (
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                      2. {selectedRole === 'admin' ? 'Administrator Details' : 'Staff Portal Details'}
                    </span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                        selectedRole === 'admin'
                          ? 'bg-emerald-50 text-[#015557] border-emerald-200'
                          : 'bg-amber-50 text-amber-800 border-amber-200'
                      }`}
                    >
                      {selectedRole === 'admin' ? 'Full Access Role' : 'Instant Staff Access'}
                    </span>
                  </div>
                )}

                {/* Administrator Invite Code (only required after initial Administrator exists) */}
                {authMode === 'signup' && selectedRole === 'admin' && !checkingAdminStatus && adminAlreadyExists && (
                  <div>
                    <label
                      htmlFor="admin-invite-code"
                      className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5"
                    >
                      Administrator Invite Code
                    </label>
                    <div className="relative">
                      <input
                        id="admin-invite-code"
                        type="text"
                        autoComplete="one-time-code"
                        value={adminInviteCode}
                        onChange={(e) => setAdminInviteCode(e.target.value)}
                        maxLength={64}
                        placeholder="Enter invite code from an existing admin"
                        required
                        disabled={isSubmitting}
                        className="w-full min-h-[46px] pl-10 pr-3.5 text-sm font-mono bg-slate-50 border border-slate-300 rounded-xl text-slate-900 placeholder:text-slate-400 hover:border-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#015557] focus-visible:border-[#015557] transition-all disabled:opacity-50"
                      />
                      <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Generate a one-time invite code inside <strong>Profile → Password &amp; Security</strong>.
                    </p>
                  </div>
                )}

                {/* Full Name Input (Sign Up only) */}
                {authMode === 'signup' && (
                  <div>
                    <label
                      htmlFor="admin-full-name"
                      className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5"
                    >
                      Full Name
                    </label>
                    <div className="relative">
                      <input
                        id="admin-full-name"
                        type="text"
                        autoComplete="name"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        maxLength={80}
                        placeholder="Kwame Mensah"
                        required
                        disabled={isSubmitting}
                        className="w-full min-h-[46px] pl-10 pr-3.5 text-sm bg-slate-50 border border-slate-300 rounded-xl text-slate-900 placeholder:text-slate-400 hover:border-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#015557] focus-visible:border-[#015557] transition-all disabled:opacity-50"
                      />
                      <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  </div>
                )}

                {/* Email Address Input */}
                <div>
                  <label
                    htmlFor="admin-email"
                    className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5"
                  >
                    Email Address
                  </label>
                  <div className="relative">
                    <input
                      id="admin-email"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      maxLength={120}
                      placeholder="name@example.com"
                      required
                      disabled={isSubmitting}
                      className="w-full min-h-[46px] pl-10 pr-3.5 text-sm bg-slate-50 border border-slate-300 rounded-xl text-slate-900 placeholder:text-slate-400 hover:border-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#015557] focus-visible:border-[#015557] transition-all disabled:opacity-50"
                    />
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                </div>

                {/* Password Input */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="admin-password"
                      className="block text-xs font-bold uppercase tracking-wider text-slate-700"
                    >
                      Password
                    </label>
                    {authMode === 'signin' ? (
                      <button
                        type="button"
                        onClick={() => {
                          setForgotEmail(email);
                          setForgotError('');
                          setForgotPasswordSubmitted(false);
                          setShowForgotPasswordModal(true);
                        }}
                        className="text-xs text-[#015557] hover:underline font-semibold cursor-pointer"
                      >
                        Forgot Password?
                      </button>
                    ) : (
                      <span className="text-[11px] text-slate-500">Min. 8 characters</span>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      id="admin-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      maxLength={128}
                      placeholder="••••••••••••"
                      required
                      disabled={isSubmitting}
                      className="w-full min-h-[46px] pl-10 pr-11 text-sm bg-slate-50 border border-slate-300 rounded-xl text-slate-900 placeholder:text-slate-400 hover:border-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#015557] focus-visible:border-[#015557] transition-all disabled:opacity-50"
                    />
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-slate-400 hover:text-slate-700 rounded-lg min-h-[40px] min-w-[40px] flex items-center justify-center transition-colors cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {/* Confirm Password Input (Sign Up only) */}
                {authMode === 'signup' && (
                  <div>
                    <label
                      htmlFor="admin-confirm-password"
                      className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5"
                    >
                      Confirm Password
                    </label>
                    <div className="relative">
                      <input
                        id="admin-confirm-password"
                        type={showConfirmPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        maxLength={128}
                        placeholder="••••••••••••"
                        required
                        disabled={isSubmitting}
                        className="w-full min-h-[46px] pl-10 pr-11 text-sm bg-slate-50 border border-slate-300 rounded-xl text-slate-900 placeholder:text-slate-400 hover:border-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#015557] focus-visible:border-[#015557] transition-all disabled:opacity-50"
                      />
                      <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                        aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-slate-400 hover:text-slate-700 rounded-lg min-h-[40px] min-w-[40px] flex items-center justify-center transition-colors cursor-pointer"
                      >
                        {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    {confirmPassword && (
                      <p
                        className={`text-xs mt-1.5 flex items-center gap-1 font-medium ${
                          password === confirmPassword ? 'text-emerald-700' : 'text-[#d80000]'
                        }`}
                      >
                        {password === confirmPassword ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Passwords match.</span>
                          </>
                        ) : (
                          <>
                            <AlertCircle className="w-3.5 h-3.5" />
                            <span>Passwords do not match.</span>
                          </>
                        )}
                      </p>
                    )}
                  </div>
                )}

                {/* Submit button */}
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full min-h-[46px] px-4 py-2.5 bg-[#015557] hover:bg-[#014345] text-white font-semibold text-sm rounded-xl transition-all shadow-md hover:shadow-lg flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#015557]"
                >
                  {isSubmitting ? (
                    <span className="flex items-center gap-2">
                      <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      <span>
                        {authMode === 'signup' ? 'Creating Account...' : 'Verifying Credentials...'}
                      </span>
                    </span>
                  ) : (
                    <>
                      <span>
                        {authMode === 'signup'
                          ? selectedRole === 'admin'
                            ? 'Create Administrator Account'
                            : 'Create Staff Portal Account'
                          : 'Sign In to Portal'}
                      </span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </>
            )}
          </form>

          {/* Return link */}
          <div className="mt-6 pt-5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <Link
              to="/"
              className="hover:text-slate-900 transition-colors flex items-center gap-1 font-medium min-h-[38px]"
            >
              ← Back to public site
            </Link>

            <span className="text-[11px] text-slate-400">
              Protected portal access
            </span>
          </div>
        </div>

        {/* Footer info */}
        <p className="text-center text-xs text-slate-500 mt-6">
          Santa Towing Administrative Portal &middot; 24/7 Operations Ghana
        </p>
      </div>

      {/* Forgot Password Modal */}
      {showForgotPasswordModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in"
        >
          <div className="bg-white rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto p-4 sm:p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-50 text-[#015557] flex items-center justify-center border border-emerald-200">
                  <HelpCircle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-base">
                    Password Recovery
                  </h3>
                  <p className="text-xs text-slate-500">
                    Reset link dispatched to your registered email
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowForgotPasswordModal(false);
                  setForgotPasswordSubmitted(false);
                  setForgotError('');
                }}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg min-h-[36px] min-w-[36px] flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {!forgotPasswordSubmitted ? (
              <form onSubmit={handleForgotPasswordSubmit} className="space-y-3">
                {forgotError && (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-[#d80000] flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{forgotError}</span>
                  </div>
                )}

                <p className="text-xs text-slate-600 leading-relaxed">
                  Enter the email address associated with your active staff or administrator account to receive password reset instructions.
                </p>

                <div>
                  <label
                    htmlFor="forgot-email"
                    className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1"
                  >
                    Enter Registered Email
                  </label>
                  <input
                    id="forgot-email"
                    type="email"
                    value={forgotEmail}
                    onChange={(e) => setForgotEmail(e.target.value)}
                    maxLength={120}
                    placeholder="name@example.com"
                    required
                    disabled={forgotSubmitting}
                    className="w-full min-h-[44px] px-3.5 text-sm bg-slate-50 border border-slate-300 rounded-xl text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#015557]"
                  />
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-2">
                  <button
                    type="submit"
                    disabled={forgotSubmitting}
                    className="flex-1 min-h-[42px] px-4 py-2 bg-[#015557] hover:bg-[#014345] text-white text-xs font-semibold rounded-xl cursor-pointer disabled:opacity-50"
                  >
                    {forgotSubmitting ? 'Sending Reset Link...' : 'Send Password Reset Email'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-4">
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="leading-relaxed">
                    <p className="font-bold mb-1">Recovery Email Sent</p>
                    <p>
                      If an account exists for <strong>{forgotEmail}</strong>, a password reset link has been sent to your inbox.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setShowForgotPasswordModal(false);
                    setForgotPasswordSubmitted(false);
                    setForgotError('');
                  }}
                  className="w-full min-h-[42px] px-4 py-2 bg-[#015557] hover:bg-[#014345] text-white text-xs font-semibold rounded-xl cursor-pointer"
                >
                  Close
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
