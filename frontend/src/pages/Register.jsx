import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import botApi from '../services/botApi';
import Icon from '../components/common/Icon';

export default function Register() {
  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    mobileNumber: '',
    email: '',
    password: '',
    confirmPassword: ''
  });

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState(null);
  const navigate = useNavigate();
  const { t } = useLanguage();

  // Password Validation Rules matching PMC Portal specifications
  const passwordRules = {
    length: formData.password.length >= 8,
    uppercase: /[A-Z]/.test(formData.password),
    lowercase: /[a-z]/.test(formData.password),
    number: /[0-9]/.test(formData.password),
    special: /[_~\-!@#$%^&*()]/.test(formData.password),
  };

  const isPasswordValid = Object.values(passwordRules).every(Boolean);
  const doPasswordsMatch = formData.password && formData.password === formData.confirmPassword;
  const isFormValid =
    formData.firstName.trim() &&
    formData.lastName.trim() &&
    formData.mobileNumber.replace(/\D/g, '').length === 10 &&
    isPasswordValid &&
    doPasswordsMatch;

  const handleChange = (field, value) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanMobile = formData.mobileNumber.replace(/\D/g, '').trim();

    if (cleanMobile.length !== 10) {
      setMessage({ type: 'error', text: 'Please enter a valid 10-digit mobile number.' });
      return;
    }

    if (!isPasswordValid) {
      setMessage({
        type: 'error',
        text: 'Password does not meet the PMC security criteria. Please check the requirements below.'
      });
      return;
    }

    if (!doPasswordsMatch) {
      setMessage({ type: 'error', text: 'Password and Confirm Password do not match.' });
      return;
    }

    setLoading(true);
    setMessage({ type: 'info', text: 'Submitting registration to PMC Portal...' });

    try {
      const result = await botApi.register({
        ...formData,
        mobileNumber: cleanMobile
      });

      if (result.success) {
        setMessage({
          type: 'success',
          text: result.message || 'Account registered successfully! Redirecting to sign in...'
        });
        setTimeout(() => {
          navigate('/login', { state: { prefilledMobile: cleanMobile } });
        }, 2000);
      } else {
        setMessage({
          type: 'error',
          text: result.message || 'Registration failed. Please verify your details.'
        });
      }
    } catch (err) {
      setMessage({
        type: 'error',
        text: err.message || 'Unable to connect to registration service.'
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="flex flex-col items-center justify-center grow px-4 py-10">
      <div className="w-full max-w-lg rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-[#1a2632] p-8 shadow-xl">
        
        {/* Department Header */}
        <div className="flex flex-col items-center text-center pb-5 mb-5 border-b border-gray-100 dark:border-gray-800">
          <div className="flex items-center gap-2 mb-2">
            <span className="h-2 w-2 rounded-full bg-plum dark:bg-lavender animate-pulse"></span>
            <span className="text-[11px] font-semibold tracking-wider text-gray-500 dark:text-gray-400 uppercase">
              {t('pmcHeader')}
            </span>
          </div>

          <h1 className="text-xl font-bold tracking-tight text-gray-900 dark:text-white">
            {t('citizenRegTitle')}
          </h1>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
            {t('regSubtitle')}
          </p>
        </div>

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

        {/* Registration Form */}
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          
          {/* Row 1: First Name & Last Name */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                First Name <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                maxLength="100"
                value={formData.firstName}
                onChange={(e) => handleChange('firstName', e.target.value)}
                placeholder="Enter First Name"
                className="w-full rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-3.5 py-2.5 text-base text-gray-900 dark:text-white focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                disabled={loading}
                required
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                Last Name <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                maxLength="100"
                value={formData.lastName}
                onChange={(e) => handleChange('lastName', e.target.value)}
                placeholder="Enter Last Name"
                className="w-full rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-3.5 py-2.5 text-base text-gray-900 dark:text-white focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                disabled={loading}
                required
              />
            </div>
          </div>

          {/* Row 2: Mobile Number & Email */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                Mobile No. <span className="text-red-500">*</span>
              </label>
              <div className="flex items-center rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20 overflow-hidden">
                <span className="px-3 py-2.5 text-xs font-semibold text-gray-500 bg-gray-50 dark:bg-gray-800/60 border-r border-gray-300 dark:border-gray-700">
                  +91
                </span>
                <input
                  type="tel"
                  maxLength="10"
                  value={formData.mobileNumber}
                  onChange={(e) => handleChange('mobileNumber', e.target.value.replace(/\D/g, ''))}
                  placeholder="10-digit number"
                  className="w-full px-3 py-2.5 text-base bg-transparent text-gray-900 dark:text-white border-0 outline-none focus:ring-0"
                  disabled={loading}
                  required
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                Email Id <span className="text-gray-400 lowercase font-normal">(optional)</span>
              </label>
              <input
                type="email"
                maxLength="100"
                value={formData.email}
                onChange={(e) => handleChange('email', e.target.value)}
                placeholder="name@example.com"
                className="w-full rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-3.5 py-2.5 text-base text-gray-900 dark:text-white focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                disabled={loading}
              />
            </div>
          </div>

          {/* Row 3: Password & Confirm Password */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                Password <span className="text-red-500">*</span>
              </label>
              <div className="relative flex items-center">
                <input
                  type={showPassword ? 'text' : 'password'}
                  maxLength="100"
                  value={formData.password}
                  onChange={(e) => handleChange('password', e.target.value)}
                  placeholder="Create Password"
                  className="w-full rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-3.5 py-2.5 pr-10 text-base text-gray-900 dark:text-white focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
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

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                Confirm Password <span className="text-red-500">*</span>
              </label>
              <div className="relative flex items-center">
                <input
                  type={showConfirmPassword ? 'text' : 'password'}
                  maxLength="100"
                  value={formData.confirmPassword}
                  onChange={(e) => handleChange('confirmPassword', e.target.value)}
                  placeholder="Confirm Password"
                  className="w-full rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-3.5 py-2.5 pr-10 text-base text-gray-900 dark:text-white focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                  disabled={loading}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  className="absolute right-3 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 transition-colors focus:outline-none"
                  title={showConfirmPassword ? 'Hide password' : 'Show password'}
                  tabIndex={-1}
                >
                  <Icon name={showConfirmPassword ? 'visibility_off' : 'visibility'} className="text-lg" />
                </button>
              </div>
            </div>
          </div>

          {/* Password Validation Checklist */}
          {formData.password && (
            <div className="p-3 rounded-xl bg-gray-50 dark:bg-gray-900/60 border border-gray-200 dark:border-gray-800 text-[11px] space-y-1.5">
              <span className="font-semibold text-gray-700 dark:text-gray-300 block mb-1">
                Password must contain:
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-gray-600 dark:text-gray-400">
                <span className={`flex items-center gap-1.5 ${passwordRules.length ? 'text-primary dark:text-lavender font-semibold' : ''}`}>
                  <Icon name={passwordRules.length ? 'check_circle' : 'radio_button_unchecked'} className="text-xs" />
                  Minimum 8 Characters
                </span>
                <span className={`flex items-center gap-1.5 ${passwordRules.uppercase ? 'text-primary dark:text-lavender font-semibold' : ''}`}>
                  <Icon name={passwordRules.uppercase ? 'check_circle' : 'radio_button_unchecked'} className="text-xs" />
                  1 Uppercase Letter (A-Z)
                </span>
                <span className={`flex items-center gap-1.5 ${passwordRules.lowercase ? 'text-primary dark:text-lavender font-semibold' : ''}`}>
                  <Icon name={passwordRules.lowercase ? 'check_circle' : 'radio_button_unchecked'} className="text-xs" />
                  1 Lowercase Letter (a-z)
                </span>
                <span className={`flex items-center gap-1.5 ${passwordRules.number ? 'text-primary dark:text-lavender font-semibold' : ''}`}>
                  <Icon name={passwordRules.number ? 'check_circle' : 'radio_button_unchecked'} className="text-xs" />
                  1 Number (0-9)
                </span>
                <span className={`flex items-center gap-1.5 ${passwordRules.special ? 'text-primary dark:text-lavender font-semibold' : ''}`}>
                  <Icon name={passwordRules.special ? 'check_circle' : 'radio_button_unchecked'} className="text-xs" />
                  1 Special Character (!@#$%)
                </span>
                {formData.confirmPassword && (
                  <span className={`flex items-center gap-1.5 ${doPasswordsMatch ? 'text-primary dark:text-lavender font-semibold' : 'text-rose-500'}`}>
                    <Icon name={doPasswordsMatch ? 'check_circle' : 'cancel'} className="text-xs" />
                    {doPasswordsMatch ? 'Passwords Match' : 'Passwords Do Not Match'}
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Submit Button */}
          <button
            type="submit"
            disabled={loading || !isFormValid}
            className="mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#392e6f] hover:bg-[#2d2459] font-bold text-white text-sm uppercase tracking-wider transition-all shadow-md hover:shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {loading ? 'Submitting to PMC Portal...' : 'REGISTER ACCOUNT'}
          </button>
        </form>

        {/* Footer Link */}
        <div className="mt-6 pt-4 border-t border-gray-100 dark:border-gray-800 text-center text-xs">
          <p className="text-gray-500 dark:text-gray-400">
            Already have an account?{' '}
            <Link
              to="/login"
              className="font-bold text-[#e65c00] hover:underline"
            >
              SIGN IN
            </Link>
          </p>
        </div>

      </div>
    </main>
  );
}
