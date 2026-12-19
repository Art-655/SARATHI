import { useState } from 'react';
import { useLanguage } from '../../context/LanguageContext';
import Icon from '../common/Icon';

const PMC_WARDS = [
  {
    id: 1,
    name_en: 'Ghole Road - Shivaji Nagar',
    name_mr: 'घोले रोड - शिवाजीनगर',
    zone: 'central',
    ward_no: 'Ward 07',
    rate: 97.2,
    sla_hours: 24,
    officer: 'Shri Timayya Jagle, AMC',
    officer_mr: 'श्री तिमय्या जगले (सहा. आयुक्त)',
    helpline: '020-25501500',
    resolved_month: 1890,
    coverage: ['FC Road', 'JM Road', 'Model Colony', 'Wakdewadi', 'Shivajinagar']
  },
  {
    id: 2,
    name_en: 'Kothrud - Bavdhan',
    name_mr: 'कोथरूड - बावधन',
    zone: 'western',
    ward_no: 'Ward 12',
    rate: 96.8,
    sla_hours: 24,
    officer: 'Smt. Archana Shrestha, AMC',
    officer_mr: 'श्रीमती अर्चना श्रेष्ठ (सहा. आयुक्त)',
    helpline: '020-25508300',
    resolved_month: 1240,
    coverage: ['Paud Road', 'Bavdhan', 'Ideal Colony', 'Chandani Chowk', 'Mayur Colony']
  },
  {
    id: 3,
    name_en: 'Bibwewadi',
    name_mr: 'बिबवेवाडी',
    zone: 'southern',
    ward_no: 'Ward 10',
    rate: 96.5,
    sla_hours: 24,
    officer: 'Smt. Nalini Suryavanshi, AMC',
    officer_mr: 'श्रीमती नलिनी सूर्यवंशी (सहा. आयुक्त)',
    helpline: '020-25508700',
    resolved_month: 1190,
    coverage: ['Kothari Blocks', 'Upper Indira Nagar', 'Chintamani Nagar', 'Marketyard']
  },
  {
    id: 4,
    name_en: 'Dhole Patil Road',
    name_mr: 'ढोले पाटील रोड',
    zone: 'central',
    ward_no: 'Ward 06',
    rate: 96.2,
    sla_hours: 24,
    officer: 'Smt. Sonal Patil, AMC',
    officer_mr: 'श्रीमती सोनल पाटील (सहा. आयुक्त)',
    helpline: '020-25508800',
    resolved_month: 1340,
    coverage: ['Bund Garden', 'Pune Station Area', 'Koregaon Park', 'Mangaldas Road']
  },
  {
    id: 5,
    name_en: 'Dhankawadi - Sahakarnagar',
    name_mr: 'धनकवडी - सहकारनगर',
    zone: 'southern',
    ward_no: 'Ward 11',
    rate: 95.8,
    sla_hours: 28,
    officer: 'Shri Vijay Kamble, AMC',
    officer_mr: 'श्री विजय कांबळे (सहा. आयुक्त)',
    helpline: '020-25508900',
    resolved_month: 1310,
    coverage: ['Padmavati', 'Balaji Nagar', 'Aranyeshwar', 'Taljai Hills Area']
  },
  {
    id: 6,
    name_en: 'Wanowrie - Ramtekdi',
    name_mr: 'वानवडी - रामटेकडी',
    zone: 'eastern',
    ward_no: 'Ward 05',
    rate: 95.4,
    sla_hours: 26,
    officer: 'Shri Kishor Shinde, AMC',
    officer_mr: 'श्री किशोर शिंदे (सहा. आयुक्त)',
    helpline: '020-25509300',
    resolved_month: 1250,
    coverage: ['Salunke Vihar', 'Kedari Nagar', 'Fatima Nagar', 'Camp Boundary']
  },
  {
    id: 7,
    name_en: 'Kasba - Vishrambaug',
    name_mr: 'कसबा - विश्रामबाग',
    zone: 'central',
    ward_no: 'Ward 09',
    rate: 95.1,
    sla_hours: 36,
    officer: 'Shri Ashish Mahadalkar, AMC',
    officer_mr: 'श्री आशिष महाडळकर (सहा. आयुक्त)',
    helpline: '020-25508400',
    resolved_month: 1650,
    coverage: ['Shaniwar Peth', 'Sadashiv Peth', 'Appa Balwant Chowk', 'Budhwar Peth']
  },
  {
    id: 8,
    name_en: 'Aundh - Baner',
    name_mr: 'औंध - बाणेर',
    zone: 'western',
    ward_no: 'Ward 08',
    rate: 94.8,
    sla_hours: 28,
    officer: 'Shri Sandip Kadam, AMC',
    officer_mr: 'श्री संदीप कदम (सहा. आयुक्त)',
    helpline: '020-25501550',
    resolved_month: 1420,
    coverage: ['Baner Road', 'Balewadi High St', 'Pashan', 'University Circle']
  },
  {
    id: 9,
    name_en: 'Vadgaon Sheri - Nagar Rd',
    name_mr: 'वडगाव शेरी - नगर रोड',
    zone: 'eastern',
    ward_no: 'Ward 04',
    rate: 94.6,
    sla_hours: 30,
    officer: 'Shri Somnath Bankar, AMC',
    officer_mr: 'श्री सोमनाथ बनकर (सहा. आयुक्त)',
    helpline: '020-25509000',
    resolved_month: 1780,
    coverage: ['Kalyani Nagar', 'Viman Nagar', 'Kharadi IT Park', 'Chandan Nagar']
  },
  {
    id: 10,
    name_en: 'Hadapsar - Mundhwa',
    name_mr: 'हडपसर - मुंढवा',
    zone: 'eastern',
    ward_no: 'Ward 14',
    rate: 94.2,
    sla_hours: 32,
    officer: 'Shri Prasad Katkar, AMC',
    officer_mr: 'श्री प्रसाद काटकर (सहा. आयुक्त)',
    helpline: '020-25509100',
    resolved_month: 2100,
    coverage: ['Magarpatta City', 'Gadital', 'Mundhwa Chowk', 'Manjari Road']
  },
  {
    id: 11,
    name_en: 'Sinhagad Road - Wadgaon',
    name_mr: 'सिंहगड रोड - वडगाव',
    zone: 'southern',
    ward_no: 'Ward 15',
    rate: 94.0,
    sla_hours: 34,
    officer: 'Shri Milind Mane, AMC',
    officer_mr: 'श्री मिलिंद माने (सहा. आयुक्त)',
    helpline: '020-25508200',
    resolved_month: 1620,
    coverage: ['Manik Baug', 'Dhayari Phata', 'Anand Nagar', 'Nanded City Gate']
  },
  {
    id: 12,
    name_en: 'Warje - Karvenagar',
    name_mr: 'वारजे - कर्वेनगर',
    zone: 'western',
    ward_no: 'Ward 13',
    rate: 93.8,
    sla_hours: 32,
    officer: 'Shri Rajesh Gurram, AMC',
    officer_mr: 'श्री राजेश गुर्रम (सहा. आयुक्त)',
    helpline: '020-25508600',
    resolved_month: 980,
    coverage: ['Karve Statue', 'Warje Malwadi', 'Cummins College Area', 'Hingne']
  },
  {
    id: 13,
    name_en: 'Yerawada - Kalas - Dhanori',
    name_mr: 'येरवडा - कळस - धानोरी',
    zone: 'northern',
    ward_no: 'Ward 02',
    rate: 93.5,
    sla_hours: 36,
    officer: 'Smt. Vijayalaxmi Kate, AMC',
    officer_mr: 'श्रीमती विजयालक्ष्मी काटे (सहा. आयुक्त)',
    helpline: '020-25509200',
    resolved_month: 1450,
    coverage: ['Shastri Nagar', 'Golf Club Rd', 'Vishrantwadi', 'Tingre Nagar']
  },
  {
    id: 14,
    name_en: 'Bhawani Peth',
    name_mr: 'भवानी पेठ',
    zone: 'central',
    ward_no: 'Ward 10',
    rate: 93.1,
    sla_hours: 38,
    officer: 'Smt. Suhasini Jadhav, AMC',
    officer_mr: 'श्रीमती सुहासिनी जाधव (सहा. आयुक्त)',
    helpline: '020-25508500',
    resolved_month: 1120,
    coverage: ['Timber Market', 'Guruwar Peth', 'Padmavati', 'Seven Loves Chowk']
  },
  {
    id: 15,
    name_en: 'Kondhwa - Yewalewadi',
    name_mr: 'कोंढवा - येवलेवाडी',
    zone: 'southern',
    ward_no: 'Ward 03',
    rate: 92.4,
    sla_hours: 42,
    officer: 'Shri Santosh Varule, AMC',
    officer_mr: 'श्री संतोष वारुळे (सहा. आयुक्त)',
    helpline: '020-25509400',
    resolved_month: 1520,
    coverage: ['NIBM Road', 'Lullanagar', 'Khadi Machine Chowk', 'Bopdev Ghat Rd']
  }
];

export default function MapTeaser() {
  const { lang, t } = useLanguage();
  const [selectedZone, setSelectedZone] = useState('all');
  const [activeWard, setActiveWard] = useState(PMC_WARDS[0]);

  const filteredWards = selectedZone === 'all'
    ? PMC_WARDS
    : PMC_WARDS.filter(w => w.zone === selectedZone);

  return (
    <section className="w-full bg-white dark:bg-[#111a22] py-16 px-4 sm:px-6 border-t border-[#f0f2f4] dark:border-[#2a3441] transition-colors">
      <div className="max-w-6xl mx-auto space-y-8">
        
        {/* Section Heading */}
        <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary/10 text-primary text-xs font-bold mb-2">
              <Icon name="domain" className="text-sm" />
              <span>Pune Municipal Corporation (PMC)</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-black text-gray-900 dark:text-white tracking-tight">
              {t('wardExplorerTitle')}
            </h2>
            <p className="text-sm text-secondary-text dark:text-periwinkle mt-1 max-w-2xl">
              {t('wardExplorerSubtitle')}
            </p>
          </div>

          {/* Zone Filter Tabs - Touch Ergonomic */}
          <div className="flex flex-wrap gap-1 bg-gray-100 dark:bg-gray-800/80 p-1 rounded-xl text-xs font-semibold">
            <button
              onClick={() => setSelectedZone('all')}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-lg transition-all flex items-center justify-center ${
                selectedZone === 'all'
                  ? 'bg-white dark:bg-[#15202b] text-primary shadow-xs'
                  : 'text-gray-500 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              {t('allZones')}
            </button>
            <button
              onClick={() => setSelectedZone('central')}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-lg transition-all flex items-center justify-center ${
                selectedZone === 'central'
                  ? 'bg-white dark:bg-[#15202b] text-primary shadow-xs'
                  : 'text-gray-500 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              {t('centralZone')}
            </button>
            <button
              onClick={() => setSelectedZone('western')}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-lg transition-all flex items-center justify-center ${
                selectedZone === 'western'
                  ? 'bg-white dark:bg-[#15202b] text-primary shadow-xs'
                  : 'text-gray-500 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              {t('westernZone')}
            </button>
            <button
              onClick={() => setSelectedZone('eastern')}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-lg transition-all flex items-center justify-center ${
                selectedZone === 'eastern'
                  ? 'bg-white dark:bg-[#15202b] text-primary shadow-xs'
                  : 'text-gray-500 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              {t('easternZone')}
            </button>
            <button
              onClick={() => setSelectedZone('southern')}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-lg transition-all flex items-center justify-center ${
                selectedZone === 'southern'
                  ? 'bg-white dark:bg-[#15202b] text-primary shadow-xs'
                  : 'text-gray-500 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              {t('southernZone')}
            </button>
          </div>
        </div>

        {/* Explorer Layout: Grid of Wards + Interactive Inspector */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          
          {/* Left Wards Grid (7 cols) */}
          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3">
            {filteredWards.map((w) => {
              const isSelected = activeWard?.id === w.id;
              return (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => setActiveWard(w)}
                  className={`p-4 rounded-2xl border text-left transition-all flex flex-col justify-between gap-3 ${
                    isSelected
                      ? 'bg-primary/5 dark:bg-primary/10 border-primary ring-2 ring-primary/20 shadow-md'
                      : 'bg-white dark:bg-[#1a2632] border-gray-200 dark:border-gray-800 hover:border-primary/50 hover:shadow-xs'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-primary">
                        {w.ward_no}
                      </span>
                      <h4 className="text-sm font-bold text-gray-900 dark:text-white mt-0.5">
                        {lang === 'mr' ? w.name_mr : w.name_en}
                      </h4>
                    </div>
                    <span className="text-xs font-bold text-primary dark:text-lavender bg-blush dark:bg-surface-dark-elevated px-2 py-0.5 rounded-md border border-lavender dark:border-periwinkle/30 shrink-0">
                      {w.rate}%
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-gray-500 dark:text-gray-400 pt-2 border-t border-gray-100 dark:border-gray-800/80">
                    <span className="flex items-center gap-1">
                      <Icon name="timer" className="text-xs" />
                      {w.sla_hours}h SLA
                    </span>
                    <span className="flex items-center gap-1">
                      <Icon name="check_circle" className="text-xs text-plum-accessible dark:text-lavender" />
                      {w.resolved_month} {t('monthlyResolved')}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right Selected Ward Inspector Card (5 cols) */}
          <div className="lg:col-span-5 bg-gradient-to-b from-gray-50 to-white dark:from-[#1a2632] dark:to-[#15202b] p-6 rounded-3xl border border-gray-200 dark:border-gray-800 shadow-xl space-y-6 lg:sticky lg:top-24">
            
            {/* Ward Header */}
            <div className="flex items-center justify-between pb-4 border-b border-gray-200 dark:border-gray-800">
              <div>
                <span className="text-xs font-extrabold uppercase tracking-wider text-primary">
                  {activeWard.ward_no} • {activeWard.zone.toUpperCase()} ZONE
                </span>
                <h3 className="text-xl font-black text-gray-900 dark:text-white mt-1">
                  {lang === 'mr' ? activeWard.name_mr : activeWard.name_en}
                </h3>
              </div>
              <div className="size-12 rounded-2xl bg-blush dark:bg-surface-dark-elevated text-primary dark:text-lavender flex items-center justify-center font-black text-sm border border-lavender dark:border-periwinkle/30 shrink-0">
                {activeWard.rate}%
              </div>
            </div>

            {/* Performance KPIs */}
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3.5 bg-white dark:bg-gray-900/60 rounded-2xl border border-gray-200 dark:border-gray-800">
                <span className="text-[11px] font-semibold text-gray-500 dark:text-gray-400 block">
                  {t('resolutionRate')}
                </span>
                <span className="text-lg font-black text-primary dark:text-lavender mt-1 block">
                  {activeWard.rate}%
                </span>
                <span className="text-[10px] text-secondary-text dark:text-periwinkle">Maharashtra RTSA Benchmark</span>
              </div>

              <div className="p-3.5 bg-white dark:bg-gray-900/60 rounded-2xl border border-gray-200 dark:border-gray-800">
                <span className="text-[11px] font-semibold text-gray-500 dark:text-gray-400 block">
                  {t('avgTurnaround')}
                </span>
                <span className="text-lg font-black text-primary mt-1 block">
                  {activeWard.sla_hours} Hours
                </span>
                <span className="text-[10px] text-secondary-text dark:text-periwinkle">Under 48h SLA Guarantee</span>
              </div>
            </div>

            {/* Official Ward Office Details */}
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between py-2 border-b border-gray-100 dark:border-gray-800">
                <span className="text-gray-500 dark:text-gray-400 font-medium flex items-center gap-1.5">
                  <Icon name="badge" className="text-sm text-primary" />
                  {t('activeOfficer')}
                </span>
                <span className="font-bold text-gray-900 dark:text-white">
                  {lang === 'mr' && activeWard.officer_mr ? activeWard.officer_mr : activeWard.officer}
                </span>
              </div>

              <div className="flex items-center justify-between py-2 border-b border-gray-100 dark:border-gray-800">
                <span className="text-gray-500 dark:text-gray-400 font-medium flex items-center gap-1.5">
                  <Icon name="call" className="text-sm text-plum-accessible dark:text-lavender" />
                  {t('citizenHelpline')}
                </span>
                <a
                  href={`tel:${activeWard.helpline}`}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-primary/10 text-primary hover:bg-primary/20 font-mono font-bold text-xs transition-colors shrink-0"
                >
                  {activeWard.helpline}
                </a>
              </div>

              <div className="py-2">
                <span className="text-gray-500 dark:text-gray-400 font-medium block mb-2">
                  Key Prabhag & Coverage Areas:
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {activeWard.coverage.map((c, i) => (
                    <span
                      key={i}
                      className="px-2.5 py-1 rounded-lg bg-gray-100 dark:bg-gray-800 text-[11px] font-medium text-gray-700 dark:text-gray-300"
                    >
                      {c}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            {/* Quick Action Footer */}
            <div className="pt-2">
              <a
                href="#hero-search"
                onClick={() => {
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-primary dark:bg-lavender hover:bg-primary/90 dark:hover:bg-blush text-white dark:text-primary font-bold text-xs uppercase tracking-wider transition-all shadow-md hover:shadow-lg"
              >
                <Icon name="add_circle" className="text-base" />
                Report Issue in {lang === 'mr' ? activeWard.name_mr : activeWard.name_en}
              </a>
            </div>

          </div>

        </div>

      </div>
    </section>
  );
}
