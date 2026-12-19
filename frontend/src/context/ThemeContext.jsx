import { createContext, useContext, useState, useEffect, useCallback } from 'react';

const ThemeContext = createContext();
const THEME_OVERRIDE_KEY = 'sarathi_theme';

function getSystemTheme() {
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

export function ThemeProvider({ children }) {
  const [hasOverride, setHasOverride] = useState(() => Boolean(localStorage.getItem(THEME_OVERRIDE_KEY)));
  const [theme, setThemeState] = useState(() => {
    const saved = localStorage.getItem(THEME_OVERRIDE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
    return getSystemTheme();
  });

  // Apply theme class & data-theme attribute to <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    root.setAttribute('data-theme', theme);
  }, [theme]);

  // Follow OS/system theme changes automatically unless user explicitly overrode it
  useEffect(() => {
    if (hasOverride || typeof window === 'undefined' || !window.matchMedia) return;
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (e) => {
      setThemeState(e.matches ? 'dark' : 'light');
    };
    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);
  }, [hasOverride]);

  const setTheme = useCallback((nextTheme) => {
    if (nextTheme === 'system') {
      localStorage.removeItem(THEME_OVERRIDE_KEY);
      setHasOverride(false);
      setThemeState(getSystemTheme());
      return;
    }
    localStorage.setItem(THEME_OVERRIDE_KEY, nextTheme);
    setHasOverride(true);
    setThemeState(nextTheme);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      localStorage.setItem(THEME_OVERRIDE_KEY, next);
      setHasOverride(true);
      return next;
    });
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, hasOverride, setTheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
}
