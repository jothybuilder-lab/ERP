import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getApiUrl } from '../utils/apiClient';
import { LoginShowcaseSlider } from '../components/auth/LoginShowcaseSlider';
import {
  Shield,
  HardHat,
  Lock,
  Mail,
  ArrowRight,
  Eye,
  EyeOff,
  AlertCircle,
  HelpCircle,
  CheckCircle2,
  Building2,
  X,
} from 'lucide-react';
import { UserRole } from '../types';

export const LoginPage: React.FC = () => {
  const { loginAs } = useAuth();
  const navigate = useNavigate();

  // Form State
  const [selectedRole, setSelectedRole] = useState<UserRole>('ADMIN');
  // Credentials are never pre-filled or embedded in the bundle.
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  // Set by apiClient when the server answered 401 (expired / revoked session)
  const [errorMessage, setErrorMessage] = useState<string | null>(() => sessionStorage.getItem('jb_session_expired'));
  const [showForgotModal, setShowForgotModal] = useState(false);

  // Role Switcher Handler
  const handleRoleSelect = (role: UserRole) => {
    setSelectedRole(role);
    setErrorMessage(null);
  };

  // Submit Login to Backend API
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setErrorMessage(null);

    try {
      const res = await fetch(getApiUrl('/api/auth/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email: email.trim(), password }),
      });

      const json = await res.json();

      if (!res.ok || !json.success) {
        setErrorMessage(json.message || 'Invalid site credentials. Access denied.');
        setIsLoading(false);
        return;
      }

      // Store authenticated JWT token
      if (json.data?.token) {
        localStorage.setItem('jb_token', json.data.token);
      }

      // Transition session state with user object and token matching dashboard
      const userRole: UserRole = json.data?.user?.role || selectedRole;
      await loginAs(userRole, json.data?.user, json.data?.token);

      setIsLoading(false);
      navigate('/');
    } catch (err) {
      // No offline/credential-less fallback: a session must always come from the server.
      console.warn('API communication error during sign-in:', err);
      setErrorMessage('Unable to reach the ERP server. Please check your connection and try again.');
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full flex flex-col lg:flex-row bg-[#0A0A0F] text-slate-800 font-sans select-none overflow-x-hidden">
      {/* ========================================================
          LEFT SECTION — 62% to 64% WIDTH
          Houses the actual existing architectural modular slider
          ======================================================== */}
      <div className="w-full lg:w-[62%] xl:w-[64%] h-[320px] sm:h-[400px] lg:h-screen flex-shrink-0 relative">
        <LoginShowcaseSlider />
      </div>

      {/* ========================================================
          RIGHT SECTION — 36% to 38% WIDTH
          Clean, elegant dark enterprise login panel matching slider
          ======================================================== */}
      <div className="w-full lg:w-[38%] xl:w-[36%] h-auto lg:h-screen flex flex-col justify-between bg-[#0B0B12] lg:border-l lg:border-slate-800/60 px-6 sm:px-10 lg:px-12 py-8 sm:py-10 lg:py-12 relative z-20 overflow-y-auto">
        {/* Top Branding & Header */}
        <div>
          <div className="flex items-center justify-between mb-8">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-white/10 border border-white/20 flex items-center justify-center p-1 shadow-sm backdrop-blur-sm overflow-hidden">
                <img
                  src="/jothy-builder-mark.png"
                  alt="Jothy Builder"
                  className="w-full h-full object-contain filter drop-shadow-sm"
                  onError={(e) => {
                    const target = e.target as HTMLElement;
                    target.style.display = 'none';
                    if (target.parentElement) {
                      target.parentElement.innerHTML = `<span class="font-black text-white text-sm">JB</span>`;
                    }
                  }}
                />
              </div>
              <div className="leading-tight">
                <h1 className="font-extrabold text-xs sm:text-sm tracking-wider text-white uppercase">
                  JOTHY BUILDER
                </h1>
                <p className="text-[10px] text-indigo-400 font-bold tracking-wider uppercase">
                  Creating Perfection • ERP
                </p>
              </div>
            </div>

            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-white/5 text-slate-300 border border-white/10">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <span>v2.4 Production</span>
            </span>
          </div>

          {/* Welcome Heading */}
          <div className="mb-6">
            <h2 className="text-2xl sm:text-[26px] font-black tracking-tight text-white font-sans">
              Welcome Back
            </h2>
            <p className="text-xs sm:text-sm text-slate-400 mt-1">
              Select your portal and enter your credentials to authenticate.
            </p>
          </div>

          {/* Portal Switcher Tabs */}
          <div className="mb-6">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
              Select Access Portal
            </label>
            <div className="grid grid-cols-2 gap-2 p-1.5 bg-slate-900/90 rounded-2xl border border-slate-800">
              {/* Admin Portal Tab */}
              <button
                type="button"
                onClick={() => handleRoleSelect('ADMIN')}
                className={`py-2.5 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 ${
                  selectedRole === 'ADMIN'
                    ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-600/30'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/50'
                }`}
              >
                <Shield className="w-4 h-4 flex-shrink-0" />
                <span>Admin Portal</span>
              </button>

              {/* Site Engineer Tab */}
              <button
                type="button"
                onClick={() => handleRoleSelect('SITE_ENGINEER')}
                className={`py-2.5 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 ${
                  selectedRole === 'SITE_ENGINEER'
                    ? 'bg-slate-800 text-white shadow-lg'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/50'
                }`}
              >
                <HardHat className="w-4 h-4 flex-shrink-0" />
                <span>Site Engineer</span>
              </button>
            </div>
          </div>

          {/* Error Message Alert */}
          {errorMessage && (
            <div className="mb-5 p-3 bg-rose-950/70 border border-rose-500/60 rounded-xl text-xs text-rose-200 flex items-center gap-2.5 animate-in fade-in">
              <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0" />
              <span className="font-medium">{errorMessage}</span>
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Username / Email Field */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                Work Email or Username
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                  <Mail className="w-4 h-4" />
                </div>
                <input
                  type="text"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@jothybuilder.com"
                  className="w-full pl-10 pr-3.5 py-2.5 text-xs bg-slate-900/70 hover:bg-slate-900 focus:bg-slate-900 border border-slate-800 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500 transition-all font-medium"
                />
              </div>
            </div>

            {/* Password Field */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-300">
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => setShowForgotModal(true)}
                  className="text-xs text-indigo-400 hover:text-indigo-300 font-semibold hover:underline"
                >
                  Forgot Password?
                </button>
              </div>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                  <Lock className="w-4 h-4" />
                </div>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your security password"
                  className="w-full pl-10 pr-10 py-2.5 text-xs bg-slate-900/70 hover:bg-slate-900 focus:bg-slate-900 border border-slate-800 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500 transition-all font-medium"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-white transition-colors"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Remember Me & Clearance Indicator */}
            <div className="flex items-center justify-between text-xs text-slate-400 pt-1">
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-700 bg-slate-900 text-indigo-600 focus:ring-indigo-500"
                />
                <span className="text-xs font-medium text-slate-300">Remember credentials</span>
              </label>

              <span className="text-[11px] font-bold text-slate-400">
                {selectedRole === 'ADMIN' ? 'Executive Access' : 'Field Access'}
              </span>
            </div>

            {/* Submit Button */}
            <div className="pt-2">
              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-3 px-4 rounded-xl font-bold text-xs uppercase tracking-wider text-white bg-indigo-600 hover:bg-indigo-500 active:bg-indigo-700 shadow-lg shadow-indigo-600/30 transition-all flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed"
              >
                {isLoading ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>Authenticating...</span>
                  </>
                ) : (
                  <>
                    <span>Sign In to {selectedRole === 'ADMIN' ? 'Admin Portal' : 'Field Operations'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>
          </form>
        </div>

        {/* Footer Area */}
        <div className="pt-6 border-t border-slate-800/80 mt-6">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="flex items-center gap-1.5 font-medium">
              <Building2 className="w-3.5 h-3.5 text-indigo-400" />
              <span>Jothy Builder Head Office</span>
            </span>

            <button
              type="button"
              onClick={() => setShowForgotModal(true)}
              className="text-indigo-400 hover:text-indigo-300 hover:underline font-semibold"
            >
              Support Desk
            </button>
          </div>
          <p className="text-[10px] text-slate-500 mt-2 font-medium">
            ISO 9001:2015 Certified • Encrypted SSL Connection • Confidential ERP
          </p>
        </div>
      </div>

      {/* Forgot Password / Access Assistance Modal */}
      {showForgotModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in">
          <div className="bg-[#12111E] rounded-2xl p-6 sm:p-7 max-w-sm w-full shadow-2xl border border-slate-800 relative text-white">
            <button
              onClick={() => setShowForgotModal(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-white p-1 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-2.5 text-indigo-400 mb-3">
              <div className="w-9 h-9 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center">
                <HelpCircle className="w-5 h-5 text-indigo-400" />
              </div>
              <h3 className="font-bold text-sm text-white uppercase tracking-wider">
                Clearance Support
              </h3>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed mb-4">
              To reset your credentials or request assignment to an active project site, contact the Jothy Builder Central Administrator:
            </p>

            <div className="bg-slate-900/90 p-3.5 rounded-xl border border-slate-800 text-xs space-y-1 mb-5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Head Office Contact</p>
              <p className="font-bold text-white">+91 94440 00001</p>
              <p className="text-indigo-400 font-mono font-medium">admin@jothybuilder.com</p>
            </div>

            <button
              type="button"
              onClick={() => setShowForgotModal(false)}
              className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-xl text-xs uppercase tracking-wider transition-colors shadow-sm"
            >
              Return to Login
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
