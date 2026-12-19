import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';

export default function ProtectedRoute({ children }) {
  const { user, authLoading, authError } = useAuth();
  const { t } = useLanguage();
  const location = useLocation();

  if (authLoading) {
    return (
      <div className="flex flex-1 items-center justify-center min-h-[60vh] bg-background-light dark:bg-background-dark">
        <div className="flex flex-col items-center gap-3 text-center">
          <span className="size-8 rounded-full border-3 border-lavender border-t-primary dark:border-periwinkle/30 dark:border-t-lavender animate-spin" />
          <p className="text-xs font-semibold tracking-wide text-secondary-text dark:text-periwinkle uppercase">
            {t('verifyingSession')}
          </p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <Navigate
        to="/login"
        replace
        state={{
          from: location,
          sessionExpired: Boolean(authError),
          message: authError || undefined,
        }}
      />
    );
  }

  return children;
}
