import { useState, useEffect, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import botApi from '../services/botApi';
import Icon from '../components/common/Icon';

export default function MyComplaints() {
  const { user, authLoading, logout } = useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [citizenName, setCitizenName] = useState(user?.name || 'Citizen');
  const [complaints, setComplaints] = useState([]);
  const [filter, setFilter] = useState('all'); // 'all' | 'Resolved' | 'Pending' | 'Rejected'
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedComplaint, setSelectedComplaint] = useState(null);
  const [isLive, setIsLive] = useState(false);
  const [fetchError, setFetchError] = useState('');

  const fetchComplaints = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    setFetchError('');
    try {
      const data = await botApi.getMyComplaints(forceRefresh);
      if (data && data.success) {
        setComplaints(data.complaints || []);
        if (data.citizen_name && data.citizen_name !== 'Citizen') {
          setCitizenName(data.citizen_name);
        }
        setIsLive(Boolean(data.is_live));
      } else {
        const msg = data?.message?.toLowerCase() || '';
        if (msg.includes('expired') || msg.includes('sign in') || msg.includes('no active') || msg.includes('auth')) {
          await logout();
          navigate('/login', {
            replace: true,
            state: {
              sessionExpired: true,
              message: data?.message || 'Your PMC portal session has expired. Please sign in again.'
            }
          });
          return;
        }
        setFetchError(data?.message || 'Unable to load live complaints from PMC right now.');
      }
    } catch (err) {
      console.error('Error fetching complaints:', err);
      setFetchError(err.message || 'Unable to reach PMC complaints service.');
    } finally {
      setLoading(false);
    }
  }, [logout, navigate]);

  useEffect(() => {
    if (authLoading || !user) return;
    if (user?.name) {
      setCitizenName(user.name);
    }
    fetchComplaints();
  }, [authLoading, user, fetchComplaints]);

  // Metrics counts
  const totalCount = complaints.length;
  const resolvedCount = complaints.filter(c => c.status.toLowerCase() === 'resolved').length;
  const pendingCount = complaints.filter(c => c.status.toLowerCase() === 'pending').length;
  const rejectedCount = complaints.filter(c => c.status.toLowerCase() === 'rejected').length;

  // Filter & Search logic
  const filteredComplaints = complaints.filter(c => {
    const matchesFilter =
      filter === 'all' ||
      c.status.toLowerCase() === filter.toLowerCase();

    const matchesSearch =
      !searchQuery.trim() ||
      c.token_no.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c.category.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c.description.toLowerCase().includes(searchQuery.toLowerCase());

    return matchesFilter && matchesSearch;
  });

  return (
    <main className="flex-1 bg-background-light dark:bg-background-dark px-4 py-8 lg:px-8">
      <div className="max-w-6xl mx-auto space-y-6">
        
        {/* Profile & Overview Header Card */}
        {fetchError && (
          <div className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 flex items-center justify-between gap-3 text-xs text-rose-700 dark:text-rose-300">
            <span>{fetchError}</span>
            <button
              type="button"
              onClick={fetchComplaints}
              className="px-3 py-1 rounded-lg bg-primary text-white font-semibold hover:bg-primary/90 transition-colors shrink-0"
            >
              Retry
            </button>
          </div>
        )}
        <div className="bg-white dark:bg-surface-dark rounded-2xl border border-lavender/70 dark:border-periwinkle/20 p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="flex items-center gap-4">
            <div className="size-16 rounded-full bg-primary dark:bg-lavender text-white dark:text-primary flex items-center justify-center font-bold text-2xl shadow-md shrink-0">
              {citizenName.charAt(0)}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl font-bold text-primary dark:text-blush">
                  {citizenName}
                </h1>
                <span className="text-[11px] font-semibold uppercase px-2 py-0.5 rounded-full bg-blush dark:bg-surface-dark-elevated text-primary dark:text-lavender border border-lavender/80 dark:border-periwinkle/25">
                  {t('citizenFallback')}
                </span>
              </div>
              <p className="text-xs text-secondary-text dark:text-periwinkle mt-1 flex items-center gap-2">
                <span>{t('pmcPortalConnected')}</span>
                <span>•</span>
                <span className="flex items-center gap-1.5 text-primary dark:text-lavender font-semibold">
                  <span className="size-2 rounded-full bg-plum dark:bg-lavender animate-pulse"></span>
                  {isLive ? t('livePmcConnected') : t('pmcVerifiedProfile')}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={() => fetchComplaints(true)}
              disabled={loading}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl border border-lavender dark:border-periwinkle/25 hover:bg-blush/60 dark:hover:bg-surface-dark-elevated text-xs font-semibold text-primary dark:text-blush transition-colors disabled:opacity-50"
              title={t('refreshRecords')}
            >
              <Icon name="refresh" className={`text-base ${loading ? 'animate-spin' : ''}`} />
              {t('refreshRecords')}
            </button>
            <Link
              to="/"
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary dark:bg-lavender hover:bg-primary/90 dark:hover:bg-blush text-white dark:text-primary text-xs font-bold transition-all shadow-sm"
            >
              {t('lodgeNewGrievance')}
            </Link>
          </div>
        </div>

        {/* Metrics Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
          <div className="bg-white dark:bg-surface-dark p-4 rounded-xl border border-lavender/70 dark:border-periwinkle/20 shadow-sm">
            <span className="text-xs font-semibold text-secondary-text dark:text-periwinkle">{t('totalGrievances')}</span>
            <div className="text-2xl font-black text-primary dark:text-blush mt-1">{totalCount}</div>
          </div>
          <div className="bg-blush/50 dark:bg-surface-dark p-4 rounded-xl border border-lavender dark:border-periwinkle/30 shadow-sm">
            <span className="text-xs font-semibold text-primary dark:text-lavender">{t('resolved')}</span>
            <div className="text-2xl font-black text-primary dark:text-lavender mt-1">{resolvedCount}</div>
          </div>
          <div className="bg-white dark:bg-surface-dark p-4 rounded-xl border border-lavender/80 dark:border-plum/40 shadow-sm">
            <span className="text-xs font-semibold text-plum-accessible dark:text-lavender">{t('pendingInProgress')}</span>
            <div className="text-2xl font-black text-plum-accessible dark:text-lavender mt-1">{pendingCount}</div>
          </div>
          <div className="bg-white dark:bg-surface-dark p-4 rounded-xl border border-rose-200 dark:border-rose-900/60 shadow-sm">
            <span className="text-xs font-semibold text-rose-700 dark:text-rose-400">{t('rejectedClosed')}</span>
            <div className="text-2xl font-black text-rose-700 dark:text-rose-400 mt-1">{rejectedCount}</div>
          </div>
        </div>

        {/* Controls: Search & Tabs */}
        <div className="bg-white dark:bg-surface-dark rounded-2xl border border-lavender/70 dark:border-periwinkle/20 p-4 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            
            {/* Filter Tabs */}
            <div className="flex rounded-xl bg-blush/60 dark:bg-background-dark p-1 text-xs font-semibold overflow-x-auto border border-lavender/50 dark:border-periwinkle/15">
              <button
                type="button"
                onClick={() => setFilter('all')}
                className={`px-3.5 py-1.5 rounded-lg transition-all ${
                  filter === 'all'
                    ? 'bg-white dark:bg-surface-dark-elevated text-primary dark:text-blush shadow-sm'
                    : 'text-secondary-text dark:text-periwinkle hover:text-primary dark:hover:text-blush'
                }`}
              >
                {t('all')} ({totalCount})
              </button>
              <button
                type="button"
                onClick={() => setFilter('Resolved')}
                className={`px-3.5 py-1.5 rounded-lg transition-all ${
                  filter === 'Resolved'
                    ? 'bg-white dark:bg-surface-dark-elevated text-primary dark:text-lavender font-bold shadow-sm'
                    : 'text-secondary-text dark:text-periwinkle hover:text-primary dark:hover:text-blush'
                }`}
              >
                {t('resolved')} ({resolvedCount})
              </button>
              <button
                type="button"
                onClick={() => setFilter('Pending')}
                className={`px-3.5 py-1.5 rounded-lg transition-all ${
                  filter === 'Pending'
                    ? 'bg-white dark:bg-surface-dark-elevated text-plum-accessible dark:text-lavender font-bold shadow-sm'
                    : 'text-secondary-text dark:text-periwinkle hover:text-primary dark:hover:text-blush'
                }`}
              >
                {t('pending')} ({pendingCount})
              </button>
              <button
                type="button"
                onClick={() => setFilter('Rejected')}
                className={`px-3.5 py-1.5 rounded-lg transition-all ${
                  filter === 'Rejected'
                    ? 'bg-white dark:bg-surface-dark-elevated text-rose-700 dark:text-rose-400 font-bold shadow-sm'
                    : 'text-secondary-text dark:text-periwinkle hover:text-primary dark:hover:text-blush'
                }`}
              >
                {t('rejected')} ({rejectedCount})
              </button>
            </div>

            {/* Search Input */}
            <div className="relative min-w-[240px]">
              <Icon name="search" className="absolute left-3 top-2.5 text-gray-400 text-sm" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('searchPlaceholder')}
                className="w-full pl-9 pr-4 py-2 text-xs bg-gray-100 dark:bg-gray-800/80 rounded-xl text-gray-900 dark:text-white placeholder:text-gray-400 outline-none focus:ring-2 focus:ring-primary/20"
              />
            </div>
          </div>

          {/* Complaints Table */}
          {loading ? (
            <div className="py-12 text-center text-xs text-gray-500 flex flex-col items-center justify-center gap-2">
              <span className="size-6 border-2 border-primary border-t-transparent rounded-full animate-spin"></span>
              <span>{t('loadingComplaints')}</span>
            </div>
          ) : filteredComplaints.length === 0 ? (
            <div className="py-12 text-center text-xs text-gray-500 space-y-3">
              <Icon name="assignment_turned_in" className="text-4xl text-gray-300 dark:text-gray-600 mx-auto" />
              <p className="text-sm font-semibold text-gray-700 dark:text-gray-300">
                {totalCount === 0 ? 'No active complaints filed on your PMC account yet.' : 'No complaints match your current filter.'}
              </p>
              <p className="text-xs text-gray-400">
                {totalCount === 0 
                  ? 'Grievances lodged via SARATHI or PMC will automatically appear here with real-time RTSA tracking.'
                  : 'Try resetting your search query or status filter above.'}
              </p>
              {totalCount === 0 && (
                <Link
                  to="/"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary/90 transition-all mt-2"
                >
                  <Icon name="add" className="text-sm" />
                  Lodge a Grievance
                </Link>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-gray-50 dark:bg-gray-800/40 text-gray-600 dark:text-gray-300 font-semibold uppercase tracking-wider border-y border-gray-200 dark:border-gray-800">
                  <tr>
                    <th className="py-3 px-4">{t('tokenNo')}</th>
                    <th className="py-3 px-4">{t('filingDate')}</th>
                    <th className="py-3 px-4">{t('expectedSla')}</th>
                    <th className="py-3 px-4">{t('category')}</th>
                    <th className="py-3 px-4">{t('description')}</th>
                    <th className="py-3 px-4">{t('status')}</th>
                    <th className="py-3 px-4 text-right">{t('action')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                  {filteredComplaints.map((item) => (
                    <tr
                      key={item.token_no}
                      className="hover:bg-gray-50/80 dark:hover:bg-gray-800/40 transition-colors"
                    >
                      <td className="py-3.5 px-4 font-mono font-bold text-primary">
                        {item.token_no}
                      </td>
                      <td className="py-3.5 px-4 text-gray-600 dark:text-gray-300 whitespace-nowrap">
                        {item.token_date}
                      </td>
                      <td className="py-3.5 px-4 text-gray-600 dark:text-gray-300 whitespace-nowrap">
                        {item.expected_date}
                      </td>
                      <td className="py-3.5 px-4 text-gray-800 dark:text-gray-200 font-medium max-w-[200px]">
                        <div className="truncate" title={item.category}>
                          {item.category}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-gray-600 dark:text-gray-400 max-w-[260px]">
                        <div className="truncate" title={item.description}>
                          {item.description}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider ${
                            item.status.toLowerCase() === 'resolved'
                              ? 'bg-lavender/50 dark:bg-surface-dark-elevated text-primary dark:text-lavender border border-periwinkle dark:border-periwinkle/40'
                              : item.status.toLowerCase() === 'rejected'
                              ? 'bg-blush dark:bg-rose-950/80 text-rose-800 dark:text-rose-300 border border-rose-300 dark:border-rose-800'
                              : 'bg-blush/60 dark:bg-plum/20 text-plum-accessible dark:text-lavender border border-lavender dark:border-plum/40'
                          }`}
                        >
                          {item.status}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <button
                          onClick={() => setSelectedComplaint(item)}
                          className="px-3 py-1 rounded-lg bg-gray-100 dark:bg-gray-800 hover:bg-primary hover:text-white text-gray-700 dark:text-gray-300 font-medium transition-colors"
                        >
                          View
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

      </div>

      {/* Detail Modal */}
      {selectedComplaint && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-xl bg-white dark:bg-[#1a2632] rounded-2xl border border-gray-200 dark:border-gray-800 p-6 shadow-2xl space-y-4">
            
            <div className="flex items-center justify-between border-b border-gray-100 dark:border-gray-800 pb-3">
              <div className="flex items-center gap-2">
                <span className="font-mono text-lg font-black text-primary">
                  Token: {selectedComplaint.token_no}
                </span>
                <span
                  className={`text-[11px] font-bold uppercase px-2 py-0.5 rounded-full ${
                    selectedComplaint.status.toLowerCase() === 'resolved'
                      ? 'bg-lavender/50 text-primary dark:bg-surface-dark-elevated dark:text-lavender'
                      : selectedComplaint.status.toLowerCase() === 'rejected'
                      ? 'bg-blush text-rose-800 dark:bg-rose-950/80 dark:text-rose-300'
                      : 'bg-blush/60 text-plum-accessible dark:bg-plum/20 dark:text-lavender'
                  }`}
                >
                  {selectedComplaint.status}
                </span>
              </div>
              <button
                onClick={() => setSelectedComplaint(null)}
                className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 p-1"
              >
                <Icon name="close" className="text-xl" />
              </button>
            </div>

            <div className="space-y-3 text-xs text-gray-700 dark:text-gray-300 leading-relaxed">
              <div className="grid grid-cols-2 gap-2 bg-gray-50 dark:bg-gray-800/50 p-3 rounded-xl">
                <div>
                  <span className="text-gray-400 block font-semibold">Token Filing Date</span>
                  <span className="font-medium">{selectedComplaint.token_date}</span>
                </div>
                <div>
                  <span className="text-gray-400 block font-semibold">Expected SLA Date</span>
                  <span className="font-medium">{selectedComplaint.expected_date}</span>
                </div>
              </div>

              <div>
                <span className="text-gray-400 block font-semibold uppercase tracking-wider text-[10px] mb-1">
                  Category & Division
                </span>
                <p className="font-medium text-gray-900 dark:text-white">
                  {selectedComplaint.category}
                </p>
                {selectedComplaint.subcategory && (
                  <p className="text-gray-500 dark:text-gray-400 text-[11px] mt-0.5">
                    {selectedComplaint.subcategory}
                  </p>
                )}
              </div>

              <div>
                <span className="text-gray-400 block font-semibold uppercase tracking-wider text-[10px] mb-1">
                  Grievance Description
                </span>
                <div className="p-3 bg-gray-50 dark:bg-gray-900/60 rounded-xl border border-gray-200 dark:border-gray-800 whitespace-pre-wrap">
                  {selectedComplaint.description}
                </div>
              </div>

              <div>
                <span className="text-gray-400 block font-semibold uppercase tracking-wider text-[10px] mb-1">
                  Citizen Information
                </span>
                <p className="font-medium">
                  <strong>Name:</strong> {citizenName}
                </p>
                <p className="text-gray-500">
                  <strong>Authority:</strong> Pune Municipal Corporation (PMC)
                </p>
              </div>
            </div>

            <div className="pt-3 border-t border-gray-100 dark:border-gray-800 flex justify-end">
              <button
                onClick={() => setSelectedComplaint(null)}
                className="px-5 py-2 rounded-xl bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-xs font-bold text-gray-800 dark:text-gray-200 transition-colors"
              >
                Close
              </button>
            </div>

          </div>
        </div>
      )}
    </main>
  );
}
