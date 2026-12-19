import { useState, useRef, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import Icon from './Icon';

export default function Header() {
  const { user, authLoading, logout } = useAuth();
  const { lang, setLang, t } = useLanguage();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleClickOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    };
    const handleEscape = (e) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [menuOpen]);

  const handleLogout = async () => {
    setMenuOpen(false);
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <header className="sticky top-0 z-50 flex items-center justify-between whitespace-nowrap border-b border-solid border-b-lavender/60 dark:border-b-periwinkle/15 bg-white/95 dark:bg-background-dark/95 backdrop-blur-sm px-3 sm:px-4 lg:px-8 py-2.5 sm:py-3.5">
      {/* Brand Logo */}
      <Link to="/" className="flex items-center gap-2 sm:gap-3 shrink-0">
        <div className="flex size-9 sm:size-10 items-center justify-center rounded-xl bg-blush dark:bg-surface-dark-elevated text-primary dark:text-lavender border border-lavender/70 dark:border-periwinkle/25 shrink-0">
          <Icon name="policy" className="text-[22px] sm:text-[26px]" />
        </div>
        <div>
          <h2 className="text-base sm:text-lg font-black leading-tight tracking-tight text-primary dark:text-blush">
            SARATHI
          </h2>
          <span className="text-[10px] font-semibold tracking-wider text-secondary-text dark:text-periwinkle uppercase hidden sm:block">
            {t('pmcPune')}
          </span>
        </div>
      </Link>

      {/* Right Controls */}
      <div className="flex items-center gap-2 sm:gap-3 lg:gap-4 shrink-0">
        {/* Language Switcher (EN | मराठी) */}
        <div className="flex rounded-lg bg-blush/70 dark:bg-surface-dark p-0.5 text-[10px] sm:text-[11px] font-bold border border-lavender/60 dark:border-periwinkle/15">
          <button
            type="button"
            onClick={() => setLang('en')}
            className={`min-h-[28px] sm:min-h-[32px] px-2 sm:px-2.5 py-1 rounded-md transition-all flex items-center justify-center ${
              lang === 'en'
                ? 'bg-white dark:bg-surface-dark-elevated text-primary dark:text-blush shadow-xs'
                : 'text-secondary-text dark:text-periwinkle hover:text-primary dark:hover:text-blush'
            }`}
          >
            EN
          </button>
          <button
            type="button"
            onClick={() => setLang('mr')}
            className={`min-h-[28px] sm:min-h-[32px] px-2 sm:px-2.5 py-1 rounded-md transition-all flex items-center justify-center ${
              lang === 'mr'
                ? 'bg-white dark:bg-surface-dark-elevated text-primary dark:text-blush shadow-xs'
                : 'text-secondary-text dark:text-periwinkle hover:text-primary dark:hover:text-blush'
            }`}
          >
            मराठी
          </button>
        </div>

        {/* User Auth & Profile Dropdown */}
        {authLoading ? (
          <div className="h-8 sm:h-9 w-28 rounded-xl bg-blush/70 dark:bg-surface-dark animate-pulse border border-lavender/50 dark:border-periwinkle/15" />
        ) : user ? (
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              className="flex items-center gap-1.5 sm:gap-2 py-1 px-2 sm:px-2.5 rounded-xl bg-blush/70 dark:bg-surface-dark hover:bg-lavender/50 dark:hover:bg-surface-dark-elevated border border-lavender/70 dark:border-periwinkle/20 transition-colors"
            >
              <div className="size-6 sm:size-7 rounded-full bg-primary dark:bg-lavender text-white dark:text-primary flex items-center justify-center text-[11px] font-bold shrink-0">
                {user.name ? user.name.charAt(0).toUpperCase() : 'C'}
              </div>
              <span className="text-xs font-semibold text-primary dark:text-blush max-w-[90px] sm:max-w-[140px] truncate">
                {user.name || 'Citizen'}
              </span>
              <Icon
                name={menuOpen ? 'expand_less' : 'expand_more'}
                className="text-base text-secondary-text dark:text-periwinkle shrink-0"
              />
            </button>

            {menuOpen && (
              <div
                role="menu"
                className="absolute right-0 mt-2 w-56 rounded-2xl bg-white dark:bg-surface-dark border border-lavender/80 dark:border-periwinkle/25 shadow-xl py-1.5 z-50 animate-fade-in"
              >
                {/* Profile Header */}
                <div className="px-3.5 py-2.5 border-b border-lavender/50 dark:border-periwinkle/15">
                  <p className="text-xs font-bold text-primary dark:text-blush truncate">
                    {user.name || 'Citizen'}
                  </p>
                  {user.mobile && (
                    <p className="text-[11px] text-secondary-text dark:text-periwinkle truncate">
                      +91 {user.mobile.length > 4 ? `${'*'.repeat(user.mobile.length - 4)}${user.mobile.slice(-4)}` : '****'}
                    </p>
                  )}
                </div>

                {/* My Complaints Link */}
                <Link
                  to="/my-complaints"
                  role="menuitem"
                  onClick={() => setMenuOpen(false)}
                  className="flex items-center gap-2.5 px-3.5 py-2 text-xs font-semibold text-primary dark:text-blush hover:bg-blush/70 dark:hover:bg-surface-dark-elevated transition-colors"
                >
                  <Icon name="dashboard" className="text-base text-plum-accessible dark:text-lavender" />
                  <span>{t('myGrievances')}</span>
                </Link>

                {/* Theme Toggle */}
                <button
                  type="button"
                  role="menuitem"
                  onClick={toggleTheme}
                  className="w-full flex items-center justify-between gap-2.5 px-3.5 py-2 text-xs font-semibold text-primary dark:text-blush hover:bg-blush/70 dark:hover:bg-surface-dark-elevated transition-colors"
                >
                  <span className="flex items-center gap-2.5">
                    <Icon
                      name={theme === 'dark' ? 'light_mode' : 'dark_mode'}
                      className="text-base text-plum-accessible dark:text-lavender"
                    />
                    <span>{theme === 'dark' ? t('lightMode') : t('darkMode')}</span>
                  </span>
                  <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-blush dark:bg-background-dark text-secondary-text dark:text-periwinkle border border-lavender/60 dark:border-periwinkle/20">
                    {theme === 'dark' ? t('darkLabel') : t('lightLabel')}
                  </span>
                </button>

                <div className="my-1 border-t border-lavender/50 dark:border-periwinkle/15" />

                {/* Logout */}
                <button
                  type="button"
                  role="menuitem"
                  onClick={handleLogout}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-semibold text-rose-600 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                >
                  <Icon name="logout" className="text-base" />
                  <span>{t('logout')}</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="flex items-center gap-1.5 sm:gap-2">
            <Link
              to="/register"
              className="hidden sm:flex items-center justify-center rounded-xl h-8 sm:h-9 px-3 text-xs font-bold text-primary dark:text-lavender hover:bg-blush/70 dark:hover:bg-surface-dark transition-colors"
            >
              {t('register')}
            </Link>
            <Link
              to="/login"
              className="flex items-center justify-center rounded-xl h-8 sm:h-9 px-3 sm:px-4 bg-primary hover:bg-primary/90 transition-colors text-white text-xs font-bold shadow-xs shrink-0"
            >
              {t('signIn')}
            </Link>
          </div>
        )}
      </div>
    </header>
  );
}
