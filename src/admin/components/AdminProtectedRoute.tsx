import React, { useState, useEffect } from 'react';
import { Navigate, useLocation, Outlet, Link } from 'react-router-dom';
import { initAuth, isAuthReady, isAuthenticated, hasRole } from '@/lib/auth';
import { ShieldAlert, ArrowLeft } from 'lucide-react';

interface AdminProtectedRouteProps {
  children?: React.ReactNode;
  requiredRole?: 'admin' | 'staff';
}

export default function AdminProtectedRoute({
  children,
  requiredRole,
}: AdminProtectedRouteProps) {
  const [ready, setReady] = useState<boolean>(() => isAuthReady());
  const [authed, setAuthed] = useState<boolean>(() => isAuthenticated());
  const location = useLocation();

  useEffect(() => {
    let active = true;

    const handleAuthChange = () => {
      if (!active) return;
      setReady(isAuthReady());
      setAuthed(isAuthenticated());
    };

    window.addEventListener('santa_admin_auth_changed', handleAuthChange);

    if (!isAuthReady()) {
      void initAuth().then(() => {
        if (!active) return;
        setReady(true);
        setAuthed(isAuthenticated());
      });
    } else {
      setAuthed(isAuthenticated());
    }

    return () => {
      active = false;
      window.removeEventListener('santa_admin_auth_changed', handleAuthChange);
    };
  }, [location.pathname]);

  if (!ready) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3 text-slate-600">
          <div className="w-8 h-8 border-2 border-slate-300 border-t-[#015557] rounded-full animate-spin" />
          <span className="text-xs font-medium">Verifying portal session...</span>
        </div>
      </div>
    );
  }

  if (!authed) {
    return <Navigate to="/nanadmin" state={{ from: location }} replace />;
  }

  if (requiredRole && !hasRole(requiredRole)) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 p-8 shadow-sm text-center">
          <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-700 mx-auto flex items-center justify-center mb-4">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h2 className="text-xl font-bold text-slate-900 mb-2">
            Administrator Access Required
          </h2>
          <p className="text-sm text-slate-600 mb-6">
            Your current account role does not have authorization to view this section. Full administrator credentials are required.
          </p>
          <Link
            to="/admin"
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#015557] text-white text-sm font-semibold rounded-xl hover:bg-[#014345] transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Return to Dashboard</span>
          </Link>
        </div>
      </div>
    );
  }

  return children ? <>{children}</> : <Outlet />;
}
