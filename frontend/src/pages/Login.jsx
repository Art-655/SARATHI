import { useState, useEffect } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import botApi from '../services/botApi';
import Icon from '../components/common/Icon';

export default function Login() {
  const [loginMethod, setLoginMethod] = useState('otp'); // 'otp' | 'password'

  // Common UI & Navigation States
  const navigate = useNavigate();
  const location = useLocation();

  // OTP Flow States
  const [otpStage, setOtpStage] = useState('send'); // 'send' | 'verify'
  const [mobileNumber, setMobileNumber] = useState(location.state?.prefilledMobile || '');
  const [otpValue, setOtpValue] = useState('');
  const [sessionId, setSessionId] = useState('');
  const [timerSeconds, setTimerSeconds] = useState(300);

  // Password Flow States
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Common UI States
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState(null);
  const { login, user, authLoading } = useAuth();
  const { t } = useLanguage();

  // Redirect already-authenticated users away from login page
  useEffect(() => {
    if (!authLoading && user) {
      const target = location.state?.from?.pathname || '/';
      navigate(target, { replace: true });
    }
  }, [authLoading, user, navigate, location.state]);

  // Handle session expired redirect messages or notices
  useEffect(() => {
    if (location.state?.message) {
      setMessage({
        type: location.state.sessionExpired ? 'error' : 'info',
        text: location.state.message
      });
    }
  }, [location.state]);

  // 5-minute Countdown Timer for OTP
  useEffect(() => {
    let interval = null;
    if (otpStage === 'verify' && timerSeconds > 0) {
      interval = setInterval(() => {
        setTimerSeconds((sec) => sec - 1);
      }, 1000);
    } else if (timerSeconds === 0 && otpStage === 'verify') {
      setMessage({ type: 'error', text: 'OTP has expired. Please request a new OTP.' });
    }
    return () => clearInterval(interval);
  }, [otpStage, timerSeconds]);

  const formatTimer = (seconds) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  // --- Step 1: Send OTP ---
  const handleSendOtp = async (e) => {
    e.preventDefault();
    const cleanMobile = mobileNumber.replace(/\D/g, '').trim();
    if (cleanMobile.length !== 10) {
      setMessage({ type: 'error', text: 'Please enter a valid 10-digit mobile number.' });
      return;
    }

    setLoading(true);
    setMessage({ type: 'info', text: 'Connecting to PMC Portal...' });

    try {
      const result = await botApi.sendOtp(cleanMobile);
      if (result.success) {
        setSessionId(result.session_id);
        setOtpStage('verify');
        setTimerSeconds(300);
        setOtpValue('');
        setMessage({ type: 'success', text: `OTP sent to +91 ${cleanMobile}` });
      } else {
        setMessage({ type: 'error', text: result.message || 'Failed to send OTP. Please try again.' });
      }
    } catch (err) {
      setMessage({ type: 'error', text: err.message || 'Unable to connect to portal service.' });
    } finally {
      setLoading(false);
    }
  };

  // --- Step 2: Verify OTP ---
  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    const cleanOtp = otpValue.replace(/\D/g, '').trim();
    if (cleanOtp.length < 4) {
      setMessage({ type: 'error', text: 'Please enter the 6-digit OTP code.' });
      return;
    }

    setLoading(true);
    setMessage({ type: 'info', text: 'Verifying OTP with PMC Portal...' });

    try {
      const result = await botApi.verifyOtp(sessionId, cleanOtp);
      if (result.success && result.access_token) {
        const stored = login({
          access_token: result.access_token,
          user: result.user || { name: result.user_name || 'Citizen', mobile: cleanOtp ? mobileNumber : '' },
        });
        if (stored) {
          setMessage({ type: 'success', text: 'Authentication successful. Redirecting...' });
          const target = location.state?.from?.pathname || '/';
          setTimeout(() => navigate(target, { replace: true }), 400);
        } else {
          setMessage({ type: 'error', text: 'Unable to store verified session.' });
        }
      } else if (result.success) {
        setMessage({ type: 'error', text: 'Authentication token missing from server response.' });
      } else {
        setMessage({ type: 'error', text: result.message || 'Invalid OTP code. Please check and try again.' });
      }
    } catch (err) {
      setMessage({ type: 'error', text: err.message || 'Verification failed. Please try again.' });
    } finally {
      setLoading(false);
    }
  };

  // --- Return to Login / Mobile Input ---
  const handleBackToLogin = () => {
    if (sessionId) {
      botApi.cancelOtp(sessionId);
    }
    setOtpStage('send');
    setOtpValue('');
    setSessionId('');
    setMessage(null);
  };

  // --- Password Login ---
  const handlePasswordLogin = async (e) => {
    e.preventDefault();
    const cleanMobile = mobileNumber.replace(/\D/g, '').trim();
    if (cleanMobile.length !== 10) {
      setMessage({ type: 'error', text: 'Please enter a valid 10-digit mobile number.' });
      return;
    }
    if (!password) {
      setMessage({ type: 'error', text: 'Please enter your password.' });
      return;
    }

    setLoading(true);
    setMessage({ type: 'info', text: 'Authenticating with PMC Portal...' });

    try {
      const result = await botApi.login(cleanMobile, password);
      if (result.success && result.access_token) {
        const stored = login({
          access_token: result.access_token,
          user: result.user || { name: result.user_name || 'Citizen', mobile: cleanMobile },
        });
        if (stored) {
          setMessage({ type: 'success', text: 'Authentication successful. Redirecting...' });
          const target = location.state?.from?.pathname || '/';
          setTimeout(() => navigate(target, { replace: true }), 400);
        } else {
          setMessage({ type: 'error', text: 'Unable to store verified session.' });
        }
      } else if (result.success) {
        setMessage({ type: 'error', text: 'Authentication token missing from server response.' });
      } else {
        setMessage({ type: 'error', text: result.message || 'Invalid credentials. Please verify your mobile number and password.' });
      }
    } catch (err) {
      setMessage({ type: 'error', text: err.message || 'Connection error. Please try again later.' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="flex flex-col items-center justify-center grow px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-lavender/70 dark:border-periwinkle/20 bg-white dark:bg-surface-dark p-8 shadow-xl">
        
        {/* Department Header */}
        <div className="flex flex-col items-center text-center pb-5 mb-5 border-b border-lavender/50 dark:border-periwinkle/15">
          <div className="flex items-center gap-2 mb-2">
            <span className="h-2 w-2 rounded-full bg-plum dark:bg-lavender animate-pulse"></span>
            <span className="text-[11px] font-semibold tracking-wider text-secondary-text dark:text-periwinkle uppercase">
              {t('pmcHeader')}
            </span>
          </div>

          <h1 className="text-xl font-bold tracking-tight text-primary dark:text-blush">
            {otpStage === 'verify' ? (
              <span className="text-[#e65c00] font-extrabold tracking-wide uppercase">{t('verifyOtpTitle')}</span>
            ) : (
              t('citizenLoginTitle')
            )}
          </h1>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
            {otpStage === 'verify'
              ? t('enterOtpLabel')
              : t('loginSubtitle')}
          </p>
        </div>

        {/* Previous grievance notice if redirected */}
        {location.state?.grievance && (
          <div className="mb-5 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 p-3 rounded-xl text-xs border border-blue-200 dark:border-blue-900 text-center">
            Log in to lodge: <em>"{location.state.grievance.substring(0, 48)}..."</em>
          </div>
        )}

        {/* Method Switcher Tabs (Visible only before OTP verification) */}
        {otpStage === 'send' && (
          <div className="mb-6 flex rounded-xl bg-blush/60 dark:bg-background-dark p-1 text-xs font-semibold border border-lavender/60 dark:border-periwinkle/15">
            <button
              type="button"
              onClick={() => { setLoginMethod('otp'); setMessage(null); }}
              className={`flex-1 py-2 rounded-lg transition-all flex items-center justify-center gap-1.5 ${
                loginMethod === 'otp'
                  ? 'bg-white dark:bg-surface-dark-elevated text-primary dark:text-blush shadow-sm'
                  : 'text-secondary-text dark:text-periwinkle hover:text-primary dark:hover:text-blush'
              }`}
            >
              <Icon name="sms" className="text-base" />
              Mobile OTP
            </button>
            <button
              type="button"
              onClick={() => { setLoginMethod('password'); setMessage(null); }}
              className={`flex-1 py-2 rounded-lg transition-all flex items-center justify-center gap-1.5 ${
                loginMethod === 'password'
                  ? 'bg-white dark:bg-surface-dark-elevated text-primary dark:text-blush shadow-sm'
                  : 'text-secondary-text dark:text-periwinkle hover:text-primary dark:hover:text-blush'
              }`}
            >
              <Icon name="lock" className="text-base" />
              Password
            </button>
          </div>
        )}

        {/* Status / Alert Banner */}
        {message && (
          <div
            className={`mb-5 p-3 rounded-xl text-xs font-medium text-center transition-all ${
              message.type === 'success'
                ? 'bg-blush dark:bg-surface-dark-elevated text-primary dark:text-lavender border border-lavender dark:border-periwinkle/30'
                : message.type === 'info'
                ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-900'
                : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900'
            }`}
          >
            {message.text}
          </div>
        )}

        {/* =================================================================== */}
        {/* OPTION A: MOBILE OTP LOGIN */}
        {/* =================================================================== */}
        {loginMethod === 'otp' && (
          <>
            {otpStage === 'send' ? (
              <form onSubmit={handleSendOtp} className="flex flex-col gap-4">
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                    Mobile No. <span className="text-red-500">*</span>
                  </label>
                  <div className="flex items-center rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20 overflow-hidden">
                    <span className="px-3.5 py-2.5 text-xs font-semibold text-gray-500 bg-gray-50 dark:bg-gray-800/60 border-r border-gray-300 dark:border-gray-700">
                      +91
                    </span>
                    <input
                      type="tel"
                      maxLength="10"
                      value={mobileNumber}
                      onChange={(e) => setMobileNumber(e.target.value.replace(/\D/g, ''))}
                      placeholder="10-digit mobile number"
                      className="w-full px-3.5 py-2.5 text-base bg-transparent text-gray-900 dark:text-white border-0 outline-none focus:ring-0"
                      disabled={loading}
                      autoFocus
                      required
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading || mobileNumber.length !== 10}
                  className="mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#e65c00] hover:bg-[#cc5200] font-bold text-white text-sm uppercase tracking-wider transition-all shadow-md hover:shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {loading ? 'Requesting OTP...' : 'GET OTP'}
                </button>
              </form>
            ) : (
              /* --- Step 2: VERIFY OTP Screen --- */
              <form onSubmit={handleVerifyOtp} className="flex flex-col gap-4">
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                    Mobile No. <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={mobileNumber}
                    readOnly
                    className="w-full rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-100 dark:bg-gray-800/80 px-4 py-2.5 text-sm font-medium text-gray-700 dark:text-gray-300 cursor-not-allowed select-none"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <div className="flex justify-between items-center">
                    <label className="text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                      OTP <span className="text-red-500">*</span>
                    </label>
                    <span className="text-xs font-mono font-semibold text-gray-500 dark:text-gray-400">
                      Expires in: {formatTimer(timerSeconds)}
                    </span>
                  </div>
                  <input
                    type="text"
                    maxLength="6"
                    value={otpValue}
                    onChange={(e) => setOtpValue(e.target.value.replace(/\D/g, ''))}
                    placeholder="Enter OTP"
                    className="w-full rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-4 py-2.5 text-base font-mono tracking-widest text-center text-gray-900 dark:text-white focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                    disabled={loading || timerSeconds === 0}
                    autoFocus
                    required
                  />
                  <p className="text-[11px] text-red-500 font-medium mt-1">
                    Tip : Your OTP will expire in 5 Minutes.
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={loading || otpValue.length < 4 || timerSeconds === 0}
                  className="mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#392e6f] hover:bg-[#2d2459] font-bold text-white text-sm uppercase tracking-wider transition-all shadow-md hover:shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {loading ? 'Verifying...' : 'VERIFY'}
                </button>

                <div className="text-center pt-2">
                  <button
                    type="button"
                    onClick={handleBackToLogin}
                    disabled={loading}
                    className="text-xs text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white font-medium flex items-center justify-center gap-1.5 mx-auto transition-colors"
                  >
                    <Icon name="arrow_back" className="text-xs" />
                    Back To Login
                  </button>
                </div>
              </form>
            )}
          </>
        )}

        {/* =================================================================== */}
        {/* OPTION B: PASSWORD LOGIN */}
        {/* =================================================================== */}
        {loginMethod === 'password' && (
          <form onSubmit={handlePasswordLogin} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                Mobile No. <span className="text-red-500">*</span>
              </label>
              <input
                type="tel"
                maxLength="10"
                value={mobileNumber}
                onChange={(e) => setMobileNumber(e.target.value.replace(/\D/g, ''))}
                placeholder="Enter Mobile No."
                className="w-full rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-4 py-2.5 text-base text-gray-900 dark:text-white focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                disabled={loading}
                autoFocus
                required
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                Password <span className="text-red-500">*</span>
              </label>
              <div className="relative flex items-center">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter Password"
                  className="w-full rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-4 py-2.5 pr-10 text-base text-gray-900 dark:text-white focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                  disabled={loading}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 transition-colors focus:outline-none"
                  title={showPassword ? 'Hide password' : 'Show password'}
                  tabIndex={-1}
                >
                  <Icon name={showPassword ? 'visibility_off' : 'visibility'} className="text-lg" />
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading || mobileNumber.length !== 10 || !password}
              className="mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#392e6f] hover:bg-[#2d2459] font-bold text-white text-sm uppercase tracking-wider transition-all shadow-md hover:shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? 'Authenticating...' : 'LOGIN'}
            </button>
          </form>
        )}

        {/* Secondary Links Footer */}
        <div className="mt-6 pt-4 border-t border-gray-100 dark:border-gray-800 flex flex-col items-center gap-2 text-xs">
          <a
            href="https://complaint.pmc.gov.in/login"
            target="_blank"
            rel="noopener noreferrer"
            className="text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 hover:underline"
          >
            Forgot Password?
          </a>
          <p className="text-gray-500 dark:text-gray-400">
            Do not have an account?{' '}
            <Link
              to="/register"
              className="font-bold text-[#e65c00] hover:underline"
            >
              REGISTER
            </Link>
          </p>
        </div>

      </div>
    </main>
  );
}
