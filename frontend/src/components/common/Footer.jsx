import { Link } from 'react-router-dom';
import { useLanguage } from '../../context/LanguageContext';
import Icon from './Icon';

export default function Footer() {
  const { t } = useLanguage();
  const currentYear = new Date().getFullYear();

  return (
    <footer className="flex flex-col gap-8 bg-white dark:bg-surface-dark border-t border-lavender/60 dark:border-periwinkle/15 px-6 sm:px-10 py-10">
      <div className="mx-auto flex w-full max-w-[960px] flex-col gap-8 md:flex-row md:justify-between">
        <div className="flex flex-col gap-3">
          <Link to="/" className="flex items-center gap-2 text-primary dark:text-blush w-fit">
            <Icon name="policy" className="text-primary dark:text-lavender text-[24px]" />
            <h2 className="text-lg font-bold">SARATHI</h2>
          </Link>
          <p className="text-sm text-secondary-text dark:text-periwinkle max-w-xs">
            {t('footerTagline')}
          </p>
        </div>

        <div className="flex flex-wrap gap-10 sm:gap-14">
          <div className="flex flex-col gap-2.5">
            <h3 className="text-sm font-bold text-primary dark:text-blush">{t('footerPlatform')}</h3>
            <Link className="text-sm text-secondary-text dark:text-periwinkle hover:text-primary dark:hover:text-blush transition-colors" to="/">
              {t('lodgeGrievance')}
            </Link>
            <Link className="text-sm text-secondary-text dark:text-periwinkle hover:text-primary dark:hover:text-blush transition-colors" to="/my-complaints">
              {t('myGrievances')}
            </Link>
            <Link className="text-sm text-secondary-text dark:text-periwinkle hover:text-primary dark:hover:text-blush transition-colors" to="/login">
              {t('signIn')}
            </Link>
            <Link className="text-sm text-secondary-text dark:text-periwinkle hover:text-primary dark:hover:text-blush transition-colors" to="/register">
              {t('register')}
            </Link>
          </div>

          <div className="flex flex-col gap-2.5">
            <h3 className="text-sm font-bold text-primary dark:text-blush">{t('footerSupport')}</h3>
            <a className="text-sm text-secondary-text dark:text-periwinkle hover:text-primary dark:hover:text-blush transition-colors" href="tel:02025501000">
              {t('footerControlRoom')}
            </a>
            <a className="text-sm text-secondary-text dark:text-periwinkle hover:text-primary dark:hover:text-blush transition-colors" href="tel:18001030222">
              {t('footerTollFree')}
            </a>
            <a
              className="text-sm text-secondary-text dark:text-periwinkle hover:text-primary dark:hover:text-blush transition-colors"
              href="https://complaint.pmc.gov.in/"
              target="_blank"
              rel="noopener noreferrer"
            >
              {t('footerOfficialPortal')}
            </a>
          </div>
        </div>
      </div>

      <div className="mx-auto flex w-full max-w-[960px] flex-col items-center justify-between gap-4 border-t border-lavender/50 dark:border-periwinkle/15 pt-6 md:flex-row">
        <p className="text-xs sm:text-sm text-secondary-text dark:text-periwinkle">
          © {currentYear} {t('footerRights')}
        </p>
        <span className="text-xs font-medium text-secondary-text dark:text-periwinkle">
          {t('footerRtsa')}
        </span>
      </div>
    </footer>
  );
}
