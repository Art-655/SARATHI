import { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import Icon from '../common/Icon';
import LiveAutomationInspector from './LiveAutomationInspector';
import { compressImageWithFallback } from '../../utils/imageCompressor';
import botApi from '../../services/botApi';

function createFallbackCoords(latitude, longitude) {
  return {
    latitude,
    longitude,
    neighborhood: 'Pune',
    ward: 'Shivajinagar - Ghole Road',
    ward_id: '7',
    prabhag_id: '13',
    address: `${latitude.toFixed(4)}°N, ${longitude.toFixed(4)}°E`,
  };
}

export default function Hero() {
  const [grievance, setGrievance] = useState("");
  const [imagePreview, setImagePreview] = useState(null);
  const [compressing, setCompressing] = useState(false);
  const [locating, setLocating] = useState(false);
  const [geoCoords, setGeoCoords] = useState(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [inspectStatement, setInspectStatement] = useState("");
  const [inspectImage, setInspectImage] = useState(null);
  const [inspectCoords, setInspectCoords] = useState(null);
  const fileInputRef = useRef(null);
  const navigate = useNavigate();
  const { user, authLoading } = useAuth();
  const { t } = useLanguage();

  useEffect(() => {
    const handleUseDraft = (e) => {
      const text = e.detail?.text;
      if (text) {
        setGrievance(text);
      }
    };
    window.addEventListener('sarathi:use-draft', handleUseDraft);
    return () => window.removeEventListener('sarathi:use-draft', handleUseDraft);
  }, []);

  const handleImageSelect = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setCompressing(true);
      const dataUrl = await compressImageWithFallback(file, { maxDimension: 1920, quality: 0.82 });
      setImagePreview(dataUrl);
    } finally {
      setCompressing(false);
    }
  };

  const removeSelectedImage = (e) => {
    e?.stopPropagation();
    setImagePreview(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleGetLocation = () => {
    if (!navigator.geolocation) {
      alert("Geolocation is not supported by your browser.");
      return;
    }

    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const { latitude, longitude } = position.coords;
        try {
          const res = await botApi.reverseGeocode(latitude, longitude);
          if (res && res.success) {
            setGeoCoords({
              latitude,
              longitude,
              neighborhood: res.matched_neighborhood,
              ward: res.administrative_ward,
              ward_id: res.ward_id,
              prabhag_id: res.prabhag_id,
              address: res.street_address,
            });
          } else {
            setGeoCoords(createFallbackCoords(latitude, longitude));
          }
        } catch (err) {
          console.error("Geocoding failed:", err);
          setGeoCoords(createFallbackCoords(latitude, longitude));
        } finally {
          setLocating(false);
        }
      },
      (error) => {
        setLocating(false);
        console.warn("Geolocation notice:", error);
        if (error.code === error.PERMISSION_DENIED) {
          alert("Please allow location access in your browser to auto-detect your Pune Ward.");
        } else {
          alert("Unable to retrieve GPS location. Please check your device location settings.");
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  };

  const handleSubmit = () => {
    if (authLoading) return;
    if (!user) {
      navigate('/login', {
        state: {
          from: { pathname: '/' },
          message: 'Please sign in to submit your grievance.',
        },
      });
      return;
    }
    if (!grievance.trim() && !imagePreview && !geoCoords) return;
    
    // Open Safe Live Automation & Pipeline Inspector with text, image, and GPS
    const stmt = grievance.trim() || (geoCoords ? `Civic Grievance Report near ${geoCoords.neighborhood}` : "Civic Grievance Report");
    setInspectStatement(stmt);
    setInspectImage(imagePreview);
    setInspectCoords(geoCoords);
    setInspectorOpen(true);
  };

  return (
    <div id="hero-search" className="relative flex flex-col items-center justify-center gap-8 px-4 py-16 lg:py-24 overflow-hidden">
      <div className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-lavender/45 via-blush/20 to-transparent dark:from-plum/15 dark:via-transparent opacity-80"></div>
      
      <div className="flex flex-col gap-4 text-center max-w-[800px] z-10">
        <div className="inline-flex items-center gap-2 self-center rounded-full bg-blush dark:bg-surface-dark-elevated border border-lavender dark:border-periwinkle/30 px-4 py-2 text-xs font-bold text-primary dark:text-lavender">
          <Icon name="auto_awesome" className="text-sm text-plum dark:text-lavender" />
          <span>{t('aiCitizenServices')}</span>
        </div>
        <h1 className="text-3xl sm:text-5xl lg:text-6xl font-black leading-tight tracking-tight text-primary dark:text-blush">
          {t('heroTitlePart1')}<br/>{t('heroTitlePart2')}
        </h1>
        <p className="text-base sm:text-lg text-secondary-text dark:text-lavender/85 max-w-[620px] self-center">
          {t('heroSubtitle')}
        </p>
      </div>

      <div className="w-full max-w-[680px] z-10 mt-2">
        {/* Modern Prompt Card Container */}
        <div className="group relative flex flex-col w-full rounded-2xl border border-lavender/80 dark:border-periwinkle/25 bg-white dark:bg-surface-dark shadow-lg dark:shadow-[0_12px_40px_rgba(5,10,22,0.55)] focus-within:border-plum dark:focus-within:border-lavender focus-within:ring-2 focus-within:ring-plum/20 transition-all duration-200 overflow-hidden">
          
          {/* Hidden File Input for Image Selection */}
          <input 
            type="file"
            ref={fileInputRef}
            onChange={handleImageSelect}
            accept="image/*"
            className="hidden"
          />

          {/* Attached Evidence & Live Location Pill Row */}
          {(imagePreview || geoCoords) && (
            <div className="flex flex-wrap items-center gap-2.5 px-4 pt-2.5 pb-1 animate-fade-in">
              {/* Attached Image Preview (36x36px rounded thumbnail only) */}
              {imagePreview && (
                <div className="group relative size-[36px] shrink-0">
                  <img 
                    src={imagePreview} 
                    alt="Attached evidence" 
                    className="size-[36px] rounded-lg object-cover border border-slate-200 dark:border-slate-700/80 shadow-xs" 
                  />
                  {/* Floating Close Button */}
                  <button 
                    type="button" 
                    onClick={removeSelectedImage} 
                    className="absolute -top-1.5 -right-1.5 size-4 rounded-full bg-slate-800 dark:bg-slate-700 hover:bg-rose-600 text-white flex items-center justify-center transition-colors shadow-xs ring-1 ring-white dark:ring-[#111923]"
                    title="Remove photo"
                  >
                    <Icon name="close" className="text-[10px]" />
                  </button>
                </div>
              )}

              {/* Live GPS Location Pill */}
              {geoCoords && (
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-blush dark:bg-surface-dark-elevated border border-lavender dark:border-periwinkle/30 text-[11px] sm:text-xs font-semibold text-primary dark:text-lavender shadow-xs animate-fade-in">
                  <Icon name="my_location" className="text-[14px] text-plum-accessible dark:text-lavender shrink-0" />
                  <span className="truncate max-w-[190px] sm:max-w-[320px]">
                    {geoCoords.neighborhood} • {geoCoords.ward} (Ward {geoCoords.ward_id})
                  </span>
                  <button
                    type="button"
                    onClick={() => setGeoCoords(null)}
                    className="size-4 rounded-full hover:bg-lavender/70 dark:hover:bg-background-dark flex items-center justify-center text-[10px] text-primary dark:text-lavender ml-0.5 transition-colors"
                    title="Remove GPS location"
                  >
                    x
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Main Textarea (borderless, 16px base font prevents iOS Safari auto-zoom) */}
          <div className="px-4 pt-3.5 pb-2">
            <textarea
              rows={2}
              value={grievance}
              onChange={(e) => setGrievance(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmit();
                }
              }}
              className="w-full resize-none border-0 bg-transparent p-0 text-base font-medium leading-relaxed text-primary dark:text-blush placeholder:text-secondary-text/75 dark:placeholder:text-periwinkle/70 focus:outline-none focus:ring-0"
              placeholder={t('heroPlaceholder')}
            />
          </div>

          {/* Bottom Action Toolbar */}
          <div className="flex items-center justify-between gap-2 px-3 py-2.5 border-t border-lavender/45 dark:border-periwinkle/15 bg-background-light/60 dark:bg-surface-dark-elevated/40">
            <div className="flex items-center gap-1.5 sm:gap-2">
              {/* Attach Photo Button */}
              <button
                type="button"
                disabled={compressing}
                onClick={() => fileInputRef.current?.click()}
                className={`relative inline-flex h-9 items-center gap-1.5 px-2.5 sm:px-3 rounded-xl text-xs font-semibold transition-all shrink-0 ${
                  compressing
                    ? 'text-primary bg-primary/10'
                    : imagePreview
                    ? 'text-primary dark:text-lavender bg-lavender/40 dark:bg-lavender/15 border border-lavender dark:border-periwinkle/30'
                    : 'text-secondary-text dark:text-periwinkle hover:text-primary dark:hover:text-blush hover:bg-blush/70 dark:hover:bg-surface-dark-elevated border border-transparent'
                }`}
                title={compressing ? 'Optimizing mobile photo for PMC portal...' : 'Attach photo of civic issue (pothole, garbage, dead animal, etc.)'}
              >
                {compressing ? (
                  <span className="size-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                ) : (
                  <Icon name="photo_camera" className="text-[18px]" />
                )}
                <span className="hidden sm:inline">{imagePreview ? 'Photo Added' : 'Attach Photo'}</span>
              </button>

              {/* One-Tap Browser Location Button */}
              <button
                type="button"
                onClick={handleGetLocation}
                disabled={locating}
                className={`relative inline-flex h-9 items-center gap-1.5 px-2.5 sm:px-3 rounded-xl text-xs font-semibold transition-all shrink-0 ${
                  geoCoords
                    ? 'text-primary dark:text-lavender bg-lavender/40 dark:bg-lavender/15 border border-lavender dark:border-periwinkle/30'
                    : locating
                    ? 'text-primary bg-primary/10 animate-pulse'
                    : 'text-secondary-text dark:text-periwinkle hover:text-primary dark:hover:text-blush hover:bg-blush/70 dark:hover:bg-surface-dark-elevated border border-transparent'
                }`}
                title={
                  geoCoords
                    ? `Live GPS: ${geoCoords.neighborhood} (${geoCoords.ward})`
                    : locating
                    ? 'Detecting your Pune location...'
                    : 'One-Tap GPS: Detect current location for auto Ward & Prabhag routing'
                }
              >
                {locating ? (
                  <span className="size-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                ) : (
                  <Icon name="my_location" className="text-[18px]" />
                )}
                <span className="hidden sm:inline">{geoCoords ? 'GPS Locked' : 'Use GPS'}</span>
              </button>
            </div>

            {/* Submit Button */}
            <button
              type="button"
              onClick={handleSubmit}
              disabled={compressing || locating || (!grievance.trim() && !imagePreview && !geoCoords)}
              className="inline-flex h-9 sm:h-10 items-center gap-2 rounded-xl bg-primary dark:bg-lavender px-4 sm:px-5 text-xs sm:text-sm font-bold text-white dark:text-primary shadow-sm hover:bg-primary/90 dark:hover:bg-blush active:scale-98 transition-all shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <span>{t('submitBtn')}</span>
              <Icon name="send" className="text-[15px]" />
            </button>
          </div>
        </div>
        
        {/* Status & Feature Badges */}
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-[11px] font-medium text-secondary-text dark:text-lavender/85">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white dark:bg-surface-dark border border-lavender/70 dark:border-periwinkle/20 shadow-2xs">
            <Icon name="check_circle" className="text-[13px] text-plum-accessible dark:text-lavender" /> {t('instantAnalysis')}
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white dark:bg-surface-dark border border-lavender/70 dark:border-periwinkle/20 shadow-2xs">
            <Icon name="check_circle" className="text-[13px] text-plum-accessible dark:text-lavender" /> {t('autoRouting')}
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white dark:bg-surface-dark border border-lavender/70 dark:border-periwinkle/20 shadow-2xs">
            <Icon name="check_circle" className="text-[13px] text-plum-accessible dark:text-lavender" /> {t('realtimeTracking')}
          </span>
        </div>
      </div>

      {/* Safe Live Automation & Pipeline Inspector */}
      <LiveAutomationInspector 
        statement={inspectStatement}
        imagePreview={inspectImage}
        geoCoords={inspectCoords}
        isOpen={inspectorOpen}
        onClose={() => setInspectorOpen(false)}
      />
    </div>
  );
}
