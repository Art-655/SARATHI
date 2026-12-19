import { useLanguage } from '../../context/LanguageContext';
import Icon from '../common/Icon';

export default function HowItWorks() {
  const { t } = useLanguage();
  const steps = [
    {
      icon: "edit_note",
      title: t('step1Title'),
      desc: t('step1Desc')
    },
    {
      icon: "psychology",
      title: t('step2Title'),
      desc: t('step2Desc')
    },
    {
      icon: "timeline",
      title: t('step3Title'),
      desc: t('step3Desc')
    }
  ];

  return (
    <div className="flex flex-col items-center gap-12 px-6 py-20 lg:px-40">
      <div className="flex flex-col items-center gap-4 text-center">
        <h2 className="text-3xl font-bold leading-tight tracking-[-0.015em] text-primary dark:text-blush sm:text-4xl">
          {t('howItWorksTitle')}
        </h2>
        <p className="max-w-[600px] text-base text-secondary-text dark:text-periwinkle">
          {t('howItWorksSubtitle')}
        </p>
      </div>

      <div className="grid w-full max-w-[960px] grid-cols-1 gap-6 md:grid-cols-3">
        {steps.map((step, index) => (
          <div key={index} className="group flex flex-col gap-6 rounded-xl border border-lavender/70 dark:border-periwinkle/20 bg-white dark:bg-surface-dark p-6 shadow-sm transition-all hover:-translate-y-1 hover:shadow-md">
            <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-blush dark:bg-surface-dark-elevated text-primary dark:text-lavender border border-lavender/60 dark:border-periwinkle/25 transition-colors group-hover:bg-primary group-hover:text-white">
              <Icon name={step.icon} className="text-[28px]" />
            </div>
            <div className="flex flex-col gap-2">
              <h3 className="text-lg font-bold text-primary dark:text-blush">{step.title}</h3>
              <p className="text-sm leading-relaxed text-secondary-text dark:text-periwinkle">
                {step.desc}
              </p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
