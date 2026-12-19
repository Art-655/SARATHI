import { useEffect, useMemo, useRef, useState } from 'react';
import { useLanguage } from '../../context/LanguageContext';
import botApi from '../../services/botApi';
import '../../styles/chatbot.css';

function SparkleIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m12 2 1.65 6.35L20 10l-6.35 1.65L12 18l-1.65-6.35L4 10l6.35-1.65L12 2Z" />
      <path d="m19 14 .85 3.15L23 18l-3.15.85L19 22l-.85-3.15L15 18l3.15-.85L19 14ZM5 15l.65 2.35L8 18l-2.35.65L5 21l-.65-2.35L2 18l2.35-.65L5 15Z" />
    </svg>
  );
}

function SendIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m3 20 18-8L3 4v6l12 2-12 2v6Z" />
    </svg>
  );
}

function CopyIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ width: 14, height: 14 }}>
      <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ width: 14, height: 14 }}>
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

function RotateIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
    </svg>
  );
}

export default function ChatBot({ defaultOpen = false }) {
  const { lang, t } = useLanguage();
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [input, setInput] = useState('');
  const [copiedKey, setCopiedKey] = useState(null);
  const [messages, setMessages] = useState([
    {
      id: 1,
      sender: 'bot',
      text: t('chatWelcome'),
    }
  ]);
  const [isTyping, setIsTyping] = useState(false);
  const messagesRef = useRef(null);
  const inputRef = useRef(null);

  // Auto-scroll messages
  useEffect(() => {
    if (messagesRef.current) {
      messagesRef.current.scrollTop = messagesRef.current.scrollHeight;
    }
  }, [messages, isTyping, isOpen]);

  const quickChips = useMemo(() => [
    { label: t('chipPothole'), text: lang === 'mr' ? 'एफसी रोडवर मोठा खड्डा पडला आहे' : 'Pothole on FC Road near Goodluck Cafe' },
    { label: t('chipGarbage'), text: lang === 'mr' ? 'कोथरूड येथे कचरा साचला आहे' : 'Garbage not collected in Kothrud area' },
    { label: t('chipWaterLeak'), text: lang === 'mr' ? 'बाणेर रस्त्यावर पाणी पुरवठा पाईपलाईन गळती' : 'Drinking water pipeline leak in Baner' },
    { label: t('chipTrackStatus'), text: lang === 'mr' ? 'माझ्या तक्रारीची स्थिती तपासा' : 'Track status of my complaint' },
    { label: t('chipEscalate'), text: lang === 'mr' ? 'माझी तक्रार उशीर झाली आहे, आरटीएसए अपील करा' : 'Draft RTSA escalation appeal for delayed complaint' },
  ], [lang, t]);

  const [activeChips, setActiveChips] = useState(quickChips);

  // Update initial welcome message & quick chips on language change if chat hasn't started
  useEffect(() => {
    setMessages((prev) => {
      if (prev.length === 1 && prev[0].id === 1) {
        return [{ id: 1, sender: 'bot', text: t('chatWelcome') }];
      }
      return prev;
    });
    if (messages.length <= 1) {
      setActiveChips(quickChips);
    }
  }, [lang, t, quickChips, messages.length]);

  const handleCopy = (text, key) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleNewChat = () => {
    setMessages([
      {
        id: Date.now(),
        sender: 'bot',
        text: t('chatWelcome'),
      }
    ]);
    setInput('');
    setActiveChips(quickChips);
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  const handleUseInForm = (draftText) => {
    if (!draftText) return;
    window.dispatchEvent(new CustomEvent('sarathi:use-draft', { detail: { text: draftText } }));
    const heroEl = document.getElementById('hero-search');
    if (heroEl) {
      heroEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    if (window.innerWidth < 640) {
      setIsOpen(false);
    }
  };

  async function submitMessage(e, customText = null) {
    if (e) e.preventDefault();
    const text = (customText || input).trim();
    if (!text || isTyping) return;

    const userMsgId = Date.now();

    // Append user message
    setMessages((current) => [
      ...current,
      {
        id: userMsgId,
        sender: 'user',
        text,
      }
    ]);

    setInput('');
    setIsTyping(true);

    // Build multi-turn history (last 12 messages)
    const history = messages.slice(-12).map((m) => ({
      role: m.sender === 'user' ? 'user' : 'model',
      content: m.text,
    }));

    try {
      const response = await botApi.chatWithAgent({
        message: text,
        history,
      });

      setMessages((current) => [
        ...current,
        {
          id: Date.now() + 1,
          sender: 'bot',
          text: response.reply || (lang === 'mr' ? 'आपली विनंती प्राप्त झाली आहे.' : 'Your civic query has been analyzed.'),
          actionType: response.action_type,
          structuredData: response.structured_data,
        }
      ]);

      if (response.suggested_chips && Array.isArray(response.suggested_chips) && response.suggested_chips.length > 0) {
        setActiveChips(response.suggested_chips);
      }
    } catch (err) {
      setMessages((current) => [
        ...current,
        {
          id: Date.now() + 1,
          sender: 'bot',
          text: `Unable to connect to SARATHI agent service: ${err.message}. Please verify the backend is running.`,
        }
      ]);
    } finally {
      setIsTyping(false);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }

  // Format bold and bullet markdown in bot messages
  const renderMessageContent = (msg) => {
    const lines = (msg.text || '').split('\n');
    return (
      <div className="message-text">
        {msg.image && (
          <img src={msg.image} alt="Civic report" className="chat-msg-thumbnail" />
        )}
        {lines.map((line, idx) => {
          if (!line.trim()) return <div key={idx} className="h-1.5" />;
          // Replace **text** with strong
          const parts = line.split(/(\*\*.*?\*\*)/g);
          return (
            <p key={idx} className="leading-relaxed">
              {parts.map((p, pIdx) => {
                if (p.startsWith('**') && p.endsWith('**')) {
                  return <strong key={pIdx}>{p.slice(2, -2)}</strong>;
                }
                return p;
              })}
            </p>
          );
        })}

        {/* Structured Civic Draft Card */}
        {msg.structuredData && msg.actionType === 'draft_ready' && (
          <div className="civic-card">
            <div className="civic-card-header">
              <span className="civic-badge dept">
                {msg.structuredData.department || 'Civic Department'}
              </span>
              <span className="civic-badge sla">
                {msg.structuredData.sla || '24h SLA'}
              </span>
            </div>

            {msg.structuredData.ward && (
              <div className="civic-card-location">
                <strong>Ward:</strong> {msg.structuredData.ward}
              </div>
            )}

            <div className="civic-card-actions">
              {msg.structuredData.draft_mr && (
                <button
                  type="button"
                  onClick={() => handleCopy(msg.structuredData.draft_mr, `mr-${msg.id}`)}
                  className="card-btn copy-btn"
                >
                  {copiedKey === `mr-${msg.id}` ? <CheckIcon /> : <CopyIcon />}
                  <span>{copiedKey === `mr-${msg.id}` ? t('chatCopied') : t('chatCopyMarathi')}</span>
                </button>
              )}

              {msg.structuredData.draft_en && (
                <button
                  type="button"
                  onClick={() => handleCopy(msg.structuredData.draft_en, `en-${msg.id}`)}
                  className="card-btn copy-btn"
                >
                  {copiedKey === `en-${msg.id}` ? <CheckIcon /> : <CopyIcon />}
                  <span>{copiedKey === `en-${msg.id}` ? t('chatCopied') : t('chatCopyEnglish')}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => handleUseInForm(msg.structuredData.draft_en || msg.structuredData.draft_mr || msg.text)}
                className="card-btn lodge-btn"
                title="Copy this drafted complaint into the main submission form"
              >
                <span>{lang === 'mr' ? 'फॉर्ममध्ये वापरा' : 'Use in Form'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Structured Ticket Tracking Card */}
        {msg.structuredData && msg.actionType === 'tracking' && (
          <div className="civic-card tracking-card">
            <div className="civic-card-header">
              <span className="civic-badge dept font-mono">
                {msg.structuredData.ticket_id}
              </span>
              <span className="civic-badge status-open">
                {msg.structuredData.current_status}
              </span>
            </div>
            <div className="civic-card-details">
              <div><strong>Officer:</strong> {msg.structuredData.assigned_officer}</div>
              <div><strong>Deadline:</strong> {msg.structuredData.sla_deadline}</div>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <section
      className={`sarathi-chat ${isOpen ? 'is-open' : 'is-closed'}`}
      aria-label="SARATHI Assistant chat"
    >
      {!isOpen ? (
        <button
          className="chat-launcher"
          onClick={() => setIsOpen(true)}
          aria-label="Open SARATHI Assistant"
          title="Open SARATHI Assistant"
        >
          <SparkleIcon />
        </button>
      ) : (
        <>
          <header className="chat-header">
            <div className="chat-brand-icon">
              <SparkleIcon />
            </div>
            <div className="chat-heading">
              <strong>{t('chatHeading')}</strong>
              <span>{t('chatSubheading')}</span>
            </div>
            <div className="chat-header-actions">
              <button
                type="button"
                className="chat-header-btn"
                onClick={handleNewChat}
                aria-label="Start new chat"
                title={lang === 'mr' ? 'नवीन संभाषण सुरू करा' : 'Start new chat'}
              >
                <RotateIcon />
              </button>
              <button
                type="button"
                className="chat-close"
                onClick={() => setIsOpen(false)}
                aria-label="Close chat"
                title="Close chat"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="m6 6 12 12M18 6 6 18" />
                </svg>
              </button>
            </div>
          </header>

          <div
            className="chat-messages"
            ref={messagesRef}
            role="log"
            aria-live="polite"
          >
            {messages.map((message) => (
              <div className={`message-row ${message.sender}`} key={message.id}>
                <div className="message-bubble">
                  {renderMessageContent(message)}
                </div>
              </div>
            ))}

            {isTyping && (
              <div className="message-row bot" aria-label="SARATHI is typing">
                <div className="message-bubble typing">
                  <i />
                  <i />
                  <i />
                </div>
              </div>
            )}
          </div>

          {/* Quick Suggestion Chips */}
          <div
            className="chat-quick-chips"
            onWheel={(e) => {
              if (e.deltaY !== 0) {
                e.currentTarget.scrollLeft += e.deltaY;
              }
            }}
          >
            {activeChips.map((chip, idx) => (
              <button
                key={idx}
                type="button"
                className="chip-btn"
                onClick={() => submitMessage(null, chip.text)}
                disabled={isTyping}
              >
                {chip.label}
              </button>
            ))}
          </div>

          {/* Composer Form */}
          <form className="chat-composer" onSubmit={(e) => submitMessage(e)}>
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder={t('chatPlaceholder')}
              aria-label={t('chatPlaceholder')}
              disabled={isTyping}
            />
            <button
              type="submit"
              disabled={!input.trim() || isTyping}
              aria-label="Send message"
              title="Send message"
            >
              <SendIcon />
            </button>
          </form>
        </>
      )}

    </section>
  );
}
