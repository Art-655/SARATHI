import { useLanguage } from '../../context/LanguageContext';

export default function Stats() {
  const { t } = useLanguage();
  const stats = [
    { value: t('statAvailabilityValue'), label: t('statAvailabilityLabel') },
    { value: t('statWardsValue'), label: t('statWardsLabel') },
    { value: t('statDeptsValue'), label: t('statDeptsLabel') },
    { value: t('statSlaValue'), label: t('statSlaLabel') },
  ];

  return (
    <div className="border-y border-lavender/60 dark:border-periwinkle/15 bg-white dark:bg-surface-dark">
      <div className="mx-auto flex max-w-[960px] flex-wrap justify-center gap-12 px-6 py-8 md:justify-between">
        {stats.map((stat, index) => (
          <div key={index} className="flex flex-col items-center gap-1">
            <span className="text-3xl font-black text-primary dark:text-blush">{stat.value}</span>
            <span className="text-sm font-medium text-secondary-text dark:text-periwinkle">{stat.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
