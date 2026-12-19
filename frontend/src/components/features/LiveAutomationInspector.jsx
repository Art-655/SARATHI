import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLanguage } from '../../context/LanguageContext';
import botApi from '../../services/botApi';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import Icon from '../common/Icon';

export default function LiveAutomationInspector({ statement, imagePreview, geoCoords, isOpen, onClose }) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [inspectData, setInspectData] = useState(null);
  const [error, setError] = useState(null);
  const [tokenCopied, setTokenCopied] = useState(false);
  const [effectiveStatement, setEffectiveStatement] = useState(statement);
  const [effectiveCoords, setEffectiveCoords] = useState(geoCoords);
  const [locationInput, setLocationInput] = useState('');
  const [locatingGps, setLocatingGps] = useState(false);
  const [locationError, setLocationError] = useState('');
  const [issueInput, setIssueInput] = useState('');
  const [issueError, setIssueError] = useState('');
  const [autofillState, setAutofillState] = useState({
    status: 'idle',
    message: '',
    mode: '',
    tokenNumber: '',
    allVerified: false,
    verifiedFields: null,
  });

  useEffect(() => {
    if (isOpen) {
      setEffectiveStatement(statement);
      setEffectiveCoords(geoCoords);
      setLocationInput('');
      setLocationError('');
      setIssueInput('');
      setIssueError('');
    }
  }, [isOpen, statement, geoCoords]);

  const handleClose = useCallback(() => {
    const wasSubmitted = autofillState.status === 'done';
    onClose();
    if (wasSubmitted) {
      navigate('/my-complaints');
    }
  }, [autofillState.status, onClose, navigate]);

  useEscapeKey(isOpen, handleClose);

  const loadInspection = useCallback(async (stmtToUse = effectiveStatement, coordsToUse = effectiveCoords) => {
    setLoading(true);
    setError(null);
    setTokenCopied(false);
    setAutofillState({
      status: 'idle',
      message: 'Review details below and click Confirm to proceed.',
      mode: '',
      tokenNumber: '',
      allVerified: false,
      verifiedFields: null,
    });
    try {
      const res = await botApi.inspectPipeline(
        stmtToUse,
        imagePreview,
        coordsToUse?.latitude,
        coordsToUse?.longitude
      );
      if (res && res.success) {
        setInspectData(res);
      } else {
        setError(res?.message || 'Unable to prepare your grievance summary.');
      }
    } catch (err) {
      setError(err.message || 'Unable to connect to Sarathi service.');
    } finally {
      setLoading(false);
    }
  }, [effectiveStatement, imagePreview, effectiveCoords]);

  const handleConfirm = async () => {
    if (loading || autofillState.status === 'running') return;
    setAutofillState({
      status: 'running',
      message: 'Submitting your grievance to PMC...',
      mode: '',
      tokenNumber: '',
      allVerified: false,
      verifiedFields: null,
    });
    try {
      const afRes = await botApi.runHeadlessAutofill(
        effectiveStatement,
        imagePreview,
        effectiveCoords?.latitude,
        effectiveCoords?.longitude
      );
      if (afRes?.success) {
        const isLiveToken = Boolean(afRes.token_number);
        const generatedToken = afRes.token_number || `PREVIEW-${String(Date.now()).slice(-6)}`;
        setAutofillState({
          status: 'done',
          mode: afRes.mode || '',
          tokenNumber: generatedToken,
          isLiveToken,
          allVerified: Boolean(afRes.all_verified),
          verifiedFields: afRes.verified_fields || null,
          message: isLiveToken ? 'Complaint Registered Successfully' : 'Grievance Preview Prepared',
        });
      } else {
        setAutofillState({
          status: 'error',
          mode: '',
          tokenNumber: '',
          allVerified: false,
          verifiedFields: null,
          message: afRes?.message || 'Unable to complete submission.',
        });
      }
    } catch {
      setAutofillState({
        status: 'error',
        mode: '',
        tokenNumber: '',
        allVerified: false,
        verifiedFields: null,
        message: 'Unable to reach PMC submission service.',
      });
    }
  };

  const handleCopyToken = () => {
    if (!autofillState.tokenNumber) return;
    navigator.clipboard.writeText(autofillState.tokenNumber);
    setTokenCopied(true);
    setTimeout(() => setTokenCopied(false), 2000);
  };

  const handleApplyIssueClarification = (e) => {
    e.preventDefault();
    const clarified = issueInput.trim();
    if (clarified.length < 4) {
      setIssueError('Please briefly describe the civic issue (e.g. pothole, garbage, street light).');
      return;
    }
    setIssueError('');
    const updatedStmt = `${clarified} — ${effectiveStatement}`;
    setEffectiveStatement(updatedStmt);
    loadInspection(updatedStmt, effectiveCoords);
  };

  const handleApplyManualLocation = (e) => {
    e.preventDefault();
    const loc = locationInput.trim();
    if (loc.length < 3) {
      setLocationError('Please enter a valid area, road, or landmark in Pune.');
      return;
    }
    setLocationError('');
    const updatedStmt = `${effectiveStatement} at ${loc}`;
    setEffectiveStatement(updatedStmt);
    loadInspection(updatedStmt, effectiveCoords);
  };

  const handleUseGpsInModal = () => {
    if (!navigator.geolocation) {
      setLocationError('Geolocation is not supported by your browser.');
      return;
    }
    setLocatingGps(true);
    setLocationError('');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const coords = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        };
        setEffectiveCoords(coords);
        setLocatingGps(false);
        loadInspection(effectiveStatement, coords);
      },
      () => {
        setLocatingGps(false);
        setLocationError('Unable to access GPS. Please type your area or address below.');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  };

  useEffect(() => {
    if (isOpen && statement) {
      loadInspection(statement, geoCoords);
    }
  }, [isOpen, statement, geoCoords, loadInspection]);

  if (!isOpen) return null;

  const stages = inspectData?.stages || {};
  const geo = stages['3_geographic_routing'] || {};
  const dept = stages['4_department_sla'] || {};
  const formFields = stages['6_form_fields'] || {};
  const needsLocation = !loading && !error && geo?.match_type === 'fallback';
  const needsDetails = !loading && !error && dept?.is_confident === false;

  const checklistItems = [
    {
      label: t('issueCategorized'),
      detail: needsDetails ? t('clarifyIssueTitle') : dept.department_name || t('preparingSummary'),
      ready: !needsDetails && Boolean(dept.department_name),
    },
    {
      label: t('wardLocationMatched'),
      detail: needsLocation
        ? t('locationLandmarkLabel')
        : geo.administrative_ward
        ? `${geo.matched_neighborhood || 'Pune'} — ${geo.administrative_ward}`
        : t('preparingSummary'),
      ready: !needsLocation && Boolean(geo.administrative_ward),
    },
    {
      label: t('pmcFormPrepared'),
      detail:
        autofillState.status === 'running'
          ? t('confirmingBtn')
          : autofillState.status === 'done'
          ? t('previewTitle')
          : t('confirmBtn'),
      ready: autofillState.status === 'done',
      pending: autofillState.status === 'running',
    },
  ];

  const isSubmitted = autofillState.status === 'done';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-2 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div className="relative w-full max-w-3xl max-h-[92vh] flex flex-col rounded-2xl bg-white dark:bg-surface-dark border border-lavender/70 dark:border-periwinkle/20 shadow-2xl overflow-hidden">
        {isSubmitted ? (
          <>
            {/* Success Screen Header */}
            <header className="flex items-center justify-end px-4 sm:px-5 pt-3.5 pb-1">
              <button
                onClick={handleClose}
                className="size-8 rounded-lg flex items-center justify-center text-secondary-text dark:text-periwinkle hover:text-primary dark:hover:text-blush hover:bg-blush/60 dark:hover:bg-background-dark transition-colors"
                title="Close and Open Dashboard"
              >
                x
              </button>
            </header>

            {/* Modern Success Screen */}
            <div className="flex-1 overflow-y-auto px-5 sm:px-8 pb-6 space-y-6">
              <div className="flex flex-col items-center text-center space-y-2">
                <div className="size-14 rounded-2xl bg-blush dark:bg-surface-dark-elevated border border-lavender dark:border-periwinkle/30 text-primary dark:text-lavender flex items-center justify-center shadow-sm">
                  <Icon name="check_circle" className="text-3xl" />
                </div>
                <h2 className="text-lg sm:text-xl font-extrabold text-primary dark:text-blush">
                  {autofillState.isLiveToken
                    ? t('registeredTitle')
                    : t('previewTitle')}
                </h2>
                <p className="text-xs sm:text-sm text-secondary-text dark:text-periwinkle max-w-md">
                  {autofillState.isLiveToken
                    ? t('registeredSubtitle')
                    : t('previewSubtitle')}
                </p>
              </div>

              {/* Prominent Reference / Token Card */}
              <div className="rounded-2xl bg-blush/75 dark:bg-surface-dark-elevated border border-lavender dark:border-periwinkle/30 p-5 sm:p-6 text-center space-y-3 shadow-xs">
                <span className="text-[11px] font-bold uppercase tracking-widest text-secondary-text dark:text-periwinkle block">
                  {autofillState.isLiveToken ? t('tokenRefLabel') : t('previewRefLabel')}
                </span>
                <div className="text-2xl sm:text-3xl font-black tracking-wider font-mono text-primary dark:text-blush select-all">
                  {autofillState.tokenNumber}
                </div>
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={handleCopyToken}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary/90 transition-colors shadow-xs"
                  >
                    <Icon name={tokenCopied ? 'check' : 'content_copy'} className="text-sm" />
                    <span>
                      {tokenCopied
                        ? t('chatCopied')
                        : autofillState.isLiveToken
                        ? t('copyTokenRef')
                        : t('copyPreviewRef')}
                    </span>
                  </button>
                </div>
              </div>

              {/* Complaint Summary Card */}
              <div className="rounded-2xl border border-lavender/70 dark:border-periwinkle/20 bg-background-light/70 dark:bg-background-dark/50 p-4 sm:p-5 space-y-3">
                <span className="text-[11px] font-bold uppercase tracking-wider text-secondary-text dark:text-periwinkle block">
                  Complaint Summary
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <span className="text-secondary-text dark:text-periwinkle block text-[11px]">Category</span>
                    <span className="font-bold text-primary dark:text-blush">
                      {dept.department_name || dept.category || 'Civic Grievance'}
                    </span>
                  </div>
                  <div>
                    <span className="text-secondary-text dark:text-periwinkle block text-[11px]">Location</span>
                    <span className="font-bold text-primary dark:text-blush">
                      {geo.administrative_ward || formFields.wardOfficeId1?.label || 'Pune'}
                    </span>
                  </div>
                  <div>
                    <span className="text-secondary-text dark:text-periwinkle block text-[11px]">Status</span>
                    <span className="inline-flex items-center gap-1 font-bold text-primary dark:text-lavender">
                      <span className="size-1.5 rounded-full bg-plum dark:bg-lavender" />
                      {autofillState.isLiveToken ? 'Submitted' : 'Preview Ready'}
                    </span>
                  </div>
                  <div>
                    <span className="text-secondary-text dark:text-periwinkle block text-[11px]">Expected Resolution</span>
                    <span className="font-bold text-primary dark:text-blush">
                      {dept.sla_hours ? `Within ${dept.sla_hours} Hours` : dept.sla_display || 'Within 48 Hours'}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Success Footer */}
            <footer className="px-5 py-3.5 border-t border-lavender/50 dark:border-periwinkle/15 bg-background-light dark:bg-surface-dark-elevated flex items-center justify-end">
              <button
                type="button"
                onClick={handleClose}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-primary text-white font-bold text-xs hover:bg-primary/90 transition-colors"
              >
                <Icon name="dashboard" className="text-sm" />
                <span>{t('goToDashboard')}</span>
              </button>
            </footer>
          </>
        ) : (
          <>
            {/* Header */}
            <header className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-lavender/50 dark:border-periwinkle/15 bg-background-light dark:bg-surface-dark-elevated">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="size-9 rounded-xl bg-blush dark:bg-background-dark text-primary dark:text-lavender flex items-center justify-center shrink-0 border border-lavender/70 dark:border-periwinkle/20">
                  <Icon name="assignment_turned_in" className="text-xl" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm sm:text-base font-bold text-primary dark:text-blush truncate">
                    {t('summaryTitle')}
                  </h2>
                  <p className="text-[11px] text-secondary-text dark:text-periwinkle truncate">
                    {t('summarySubtitle')}
                  </p>
                </div>
              </div>

              <button
                onClick={handleClose}
                className="size-8 rounded-lg flex items-center justify-center text-secondary-text dark:text-periwinkle hover:text-primary dark:hover:text-blush hover:bg-blush/60 dark:hover:bg-background-dark transition-colors shrink-0"
                title="Close Summary"
              >
                x
              </button>
            </header>

            {/* Status Bar (only shown while confirming or on error) */}
            {autofillState.status !== 'idle' && (
              <div className="bg-blush/70 dark:bg-surface-dark-elevated/60 border-b border-lavender/70 dark:border-periwinkle/20 px-5 py-2.5 flex items-center justify-end">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/85 dark:bg-background-dark/70 border border-lavender dark:border-periwinkle/30 text-[11px] font-semibold text-primary dark:text-lavender shrink-0">
                  {autofillState.status === 'running' ? (
                    <span className="size-3 border-2 border-primary dark:border-lavender border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <Icon name="info" className="text-xs text-rose-500" />
                  )}
                  <span>{autofillState.message}</span>
                </div>
              </div>
            )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-14 gap-3">
              <div className="size-8 border-2 border-primary dark:border-lavender border-t-transparent rounded-full animate-spin"></div>
              <p className="text-xs font-medium text-secondary-text dark:text-periwinkle">
                Preparing your grievance details and verifying ward routing...
              </p>
            </div>
          ) : error ? (
            <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-xs">
              {error}
            </div>
          ) : (
            <>
              {/* Readiness Checklist */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {checklistItems.map((item) => (
                  <div
                    key={item.label}
                    className="flex items-start gap-2.5 p-3 rounded-xl border border-lavender/60 dark:border-periwinkle/20 bg-background-light/60 dark:bg-surface-dark-elevated/50"
                  >
                    {item.pending ? (
                      <span className="mt-0.5 size-4 border-2 border-primary dark:border-lavender border-t-transparent rounded-full animate-spin shrink-0" />
                    ) : (
                      <Icon
                        name={item.ready ? 'check_circle' : 'schedule'}
                        className={`text-base mt-0.5 shrink-0 ${
                          item.ready
                            ? 'text-primary dark:text-lavender'
                            : 'text-secondary-text dark:text-periwinkle'
                        }`}
                      />
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-primary dark:text-blush">{item.label}</div>
                      <div className="text-[11px] text-secondary-text dark:text-periwinkle break-words">
                        {item.detail}
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Issue Clarification Prompt when complaint is too vague */}
              {needsDetails && (
                <div className="p-4 rounded-xl border border-plum/40 dark:border-lavender/30 bg-blush/70 dark:bg-surface-dark-elevated/70 space-y-3">
                  <div className="flex items-start gap-2.5">
                    <Icon name="help_outline" className="text-lg text-primary dark:text-lavender mt-0.5 shrink-0" />
                    <div>
                      <h3 className="text-xs sm:text-sm font-bold text-primary dark:text-blush">
                        Clarify Your Civic Issue
                      </h3>
                      <p className="text-[11px] sm:text-xs text-secondary-text dark:text-periwinkle mt-0.5">
                        We couldn&apos;t identify the municipal category from your text. Briefly describe what is wrong (e.g., garbage overflow, pothole, street light, water leak).
                      </p>
                    </div>
                  </div>
                  <form onSubmit={handleApplyIssueClarification} className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={issueInput}
                      onChange={(e) => setIssueInput(e.target.value)}
                      placeholder="e.g. Street light not working, pothole on road..."
                      className="flex-1 rounded-xl border border-lavender dark:border-periwinkle/30 bg-white dark:bg-background-dark px-3 py-2 text-xs text-primary dark:text-blush focus:outline-none focus:ring-2 focus:ring-plum/30"
                    />
                    <button
                      type="submit"
                      className="px-3.5 py-2 rounded-xl bg-primary text-white text-xs font-semibold hover:bg-primary/90 transition-colors shrink-0"
                    >
                      Apply Issue
                    </button>
                  </form>
                  {issueError && (
                    <p className="text-[11px] font-medium text-rose-600 dark:text-rose-300">{issueError}</p>
                  )}
                </div>
              )}

              {/* Location Required Prompt when citizen forgot to provide location */}
              {needsLocation && (
                <div className="p-4 rounded-xl border border-plum/40 dark:border-lavender/30 bg-blush/70 dark:bg-surface-dark-elevated/70 space-y-3">
                  <div className="flex items-start gap-2.5">
                    <Icon name="location_on" className="text-lg text-primary dark:text-lavender mt-0.5 shrink-0" />
                    <div>
                      <h3 className="text-xs sm:text-sm font-bold text-primary dark:text-blush">
                        Location Needed to Route Your Grievance
                      </h3>
                      <p className="text-[11px] sm:text-xs text-secondary-text dark:text-periwinkle mt-0.5">
                        We couldn&apos;t detect your area or address. Share your GPS location or enter your Pune area / landmark so we assign the right ward office.
                      </p>
                    </div>
                  </div>
                  <form onSubmit={handleApplyManualLocation} className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={locationInput}
                      onChange={(e) => setLocationInput(e.target.value)}
                      placeholder="e.g. Hadapsar, Mahadev Nagar, Kothrud..."
                      className="flex-1 rounded-xl border border-lavender dark:border-periwinkle/30 bg-white dark:bg-background-dark px-3 py-2 text-xs text-primary dark:text-blush focus:outline-none focus:ring-2 focus:ring-plum/30"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="submit"
                        className="px-3.5 py-2 rounded-xl bg-primary text-white text-xs font-semibold hover:bg-primary/90 transition-colors shrink-0"
                      >
                        Apply Location
                      </button>
                      <button
                        type="button"
                        onClick={handleUseGpsInModal}
                        disabled={locatingGps}
                        className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-lavender dark:border-periwinkle/30 bg-white dark:bg-background-dark text-primary dark:text-lavender text-xs font-semibold hover:bg-lavender/30 transition-colors shrink-0 disabled:opacity-50"
                      >
                        <Icon name="my_location" className="text-sm" />
                        <span>{locatingGps ? 'Locating...' : 'Use GPS'}</span>
                      </button>
                    </div>
                  </form>
                  {locationError && (
                    <p className="text-[11px] font-medium text-rose-600 dark:text-rose-300">{locationError}</p>
                  )}
                </div>
              )}

              {/* Citizen Grievance Receipt Card */}
              <div className="p-4 rounded-xl border border-lavender/70 dark:border-periwinkle/20 bg-white dark:bg-surface-dark-elevated/40 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-lavender/40 dark:border-periwinkle/15">
                  <div>
                    <span className="text-[11px] font-bold uppercase tracking-wider text-secondary-text dark:text-periwinkle">
                      Prepared Complaint Details
                    </span>
                    <h3 className="text-sm font-bold text-primary dark:text-blush mt-0.5">
                      {dept.department_name || 'General Civic Grievance'}
                    </h3>
                  </div>
                  {dept.sla_display && (
                    <span className="px-2.5 py-1 rounded-full bg-blush dark:bg-background-dark border border-lavender dark:border-periwinkle/30 text-[11px] font-bold text-primary dark:text-lavender">
                      {dept.sla_display}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <span className="text-[11px] font-semibold text-secondary-text dark:text-periwinkle block">
                      Ward Office
                    </span>
                    <span className="font-semibold text-primary dark:text-blush">
                      {needsLocation
                        ? 'Pending location'
                        : geo.administrative_ward || formFields.wardOfficeId1?.label || 'Not detected'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] font-semibold text-secondary-text dark:text-periwinkle block">
                      Category
                    </span>
                    <span className="font-semibold text-primary dark:text-blush">
                      {dept.category || formFields.categoryDetailId?.label || 'Civic Issue'}
                    </span>
                  </div>
                  <div className="sm:col-span-2">
                    <span className="text-[11px] font-semibold text-secondary-text dark:text-periwinkle block">
                      Location &amp; Landmark
                    </span>
                    <span className="font-medium text-primary dark:text-blush">
                      {needsLocation
                        ? 'Please provide your area or GPS location above'
                        : `${formFields.manualLocation?.value || geo.matched_neighborhood || 'Pune'}${
                            formFields.landmark?.value ? ` (${formFields.landmark.value})` : ''
                          }`}
                    </span>
                  </div>
                </div>

                {imagePreview && (
                  <div className="flex items-center gap-3 p-2.5 rounded-lg bg-blush/50 dark:bg-background-dark/60 border border-lavender/60 dark:border-periwinkle/20">
                    <img
                      src={imagePreview}
                      alt="Attached evidence"
                      className="size-12 rounded-md object-cover border border-lavender shrink-0"
                    />
                    <div>
                      <div className="text-xs font-bold text-primary dark:text-blush">Photo Evidence Attached</div>
                      <div className="text-[11px] text-secondary-text dark:text-periwinkle">
                        Included with your grievance record
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <footer className="px-4 sm:px-5 py-3 border-t border-lavender/50 dark:border-periwinkle/15 bg-background-light dark:bg-surface-dark-elevated flex items-center justify-end gap-2 text-xs">
            <button
              type="button"
              onClick={handleClose}
              className="px-3.5 py-1.5 rounded-lg border border-lavender dark:border-periwinkle/30 text-primary dark:text-lavender font-semibold text-xs hover:bg-blush/60 dark:hover:bg-background-dark transition-colors"
            >
              {t('cancelBtn')}
            </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={loading || Boolean(error) || needsLocation || needsDetails || autofillState.status === 'running'}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-primary text-white font-semibold text-xs hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            <Icon name="check_circle" className="text-sm" />
            <span>{autofillState.status === 'running' ? t('confirmingBtn') : t('confirmBtn')}</span>
          </button>
        </footer>
          </>
        )}
      </div>
    </div>
  );
}
