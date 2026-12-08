import { useEffect, useRef, useState } from "react";
import { apiUrl } from "../config/api";
import "./SwasthyaAiChat.css";

const QUICK_PROMPTS = [
  {
    id: "fever",
    icon: "🌡️",
    title: "Fever and headache",
    prompt: "I have had a fever and headache. Can you help me understand what to watch out for?",
  },
  {
    id: "cough",
    icon: "🫁",
    title: "Cough and cold",
    prompt: "I have a cough and cold symptoms. What general steps and warning signs should I know?",
  },
  {
    id: "stomach",
    icon: "🩺",
    title: "Stomach discomfort",
    prompt: "I am experiencing stomach discomfort. What questions matter and when should I see a doctor?",
  },
  {
    id: "tiredness",
    icon: "⚡",
    title: "Unusual tiredness",
    prompt: "I have been feeling unusually tired lately. What general factors could be involved?",
  },
  {
    id: "skin",
    icon: "🩹",
    title: "Skin irritation",
    prompt: "I noticed some skin irritation or rash. What should I monitor and when is care needed?",
  },
  {
    id: "general",
    icon: "💬",
    title: "General health questions",
    prompt: "I have a general health question and would like guidance on next steps.",
  },
];

const URGENCY_LABELS = {
  routine: { label: "Routine Guidance", className: "urgency-routine" },
  prompt_care: { label: "Prompt Medical Care", className: "urgency-prompt" },
  urgent: { label: "Urgent Attention", className: "urgency-urgent" },
};

function AiSparkIcon() {
  return (
    <svg
      className="ai-nav-svg"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M12 2L14.2 8.2L20.5 10.5L14.2 12.8L12 19L9.8 12.8L3.5 10.5L9.8 8.2L12 2Z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path
        d="M19 15L19.9 17.1L22 18L19.9 18.9L19 21L18.1 18.9L16 18L18.1 17.1L19 15Z"
        fill="currentColor"
      />
    </svg>
  );
}

export { AiSparkIcon };

export default function SwasthyaAiChat({
  onNavigateHome,
  onOpenFacilities,
  onOpenSignIn,
  isSignedIn,
  onSignOut,
}) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [consentGiven, setConsentGiven] = useState(false);
  const [errorBanner, setErrorBanner] = useState("");
  const [backendStatus, setBackendStatus] = useState({
    loading: true,
    available: false,
    model: "",
    offline: false,
  });

  const messagesEndRef = useRef(null);
  const textareaRef = useRef(null);
  const inFlightRef = useRef(false);

  useEffect(() => {
    let active = true;

    async function checkStatus() {
      try {
        const res = await fetch(apiUrl("/ai/status"));
        if (!res.ok) {
          throw new Error("Status unavailable");
        }
        const data = await res.json();
        if (active) {
          setBackendStatus({
            loading: false,
            available: Boolean(data.available),
            model: data.model || "",
            offline: false,
          });
        }
      } catch {
        if (active) {
          setBackendStatus({
            loading: false,
            available: false,
            model: "",
            offline: true,
          });
        }
      }
    }

    checkStatus();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isSending]);

  const buildHistoryPayload = (currentMessages) => {
    return currentMessages
      .filter((msg) => !msg.isError && !msg.emergency)
      .slice(-10)
      .map((msg) => ({
        role: msg.role,
        content:
          msg.role === "user"
            ? msg.text
            : [msg.reply?.summary, msg.reply?.follow_up_question]
                .filter(Boolean)
                .join(" "),
      }));
  };

  const sendMessage = async (overrideText) => {
    const text = (typeof overrideText === "string" ? overrideText : input).trim();
    if (!text || inFlightRef.current || isSending) {
      return;
    }

    if (!consentGiven) {
      setErrorBanner(
        "Please review the privacy notice below and confirm your consent before sending a message."
      );
      return;
    }

    setErrorBanner("");
    inFlightRef.current = true;
    setIsSending(true);
    if (typeof overrideText !== "string") {
      setInput("");
    }

    const userMsg = {
      id: `user-${Date.now()}`,
      role: "user",
      text,
      timestamp: new Date().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      }),
    };

    const historyPayload = buildHistoryPayload(messages);
    setMessages((prev) => [...prev, userMsg]);

    try {
      const response = await fetch(apiUrl("/ai/chat"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: text,
          history: historyPayload,
          consent: true,
        }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok || !data.success) {
        throw new Error(
          data.message ||
            "Swasthya AI could not process your request right now. Please try again."
        );
      }

      const aiMsg = {
        id: `ai-${Date.now()}`,
        role: "assistant",
        emergency: Boolean(data.emergency),
        emergencyInfo: data.emergency_info || null,
        reply: data.reply || null,
        timestamp: new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
      };

      setMessages((prev) => [...prev, aiMsg]);
    } catch (err) {
      const errorMsg = {
        id: `err-${Date.now()}`,
        role: "assistant",
        isError: true,
        text:
          err?.message ||
          "Unable to reach the Swasthya AI backend. Please verify the server is running.",
        timestamp: new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
      };
      setMessages((prev) => [...prev, errorMsg]);
    } finally {
      inFlightRef.current = false;
      setIsSending(false);
      textareaRef.current?.focus();
    }
  };

  const handleKeyDown = (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      sendMessage();
    }
  };

  const handleClearConversation = () => {
    if (isSending) return;
    setMessages([]);
    setErrorBanner("");
  };

  const handleNewConversation = () => {
    if (isSending) return;
    setMessages([]);
    setInput("");
    setErrorBanner("");
    textareaRef.current?.focus();
  };

  const handleQuickPrompt = (promptText) => {
    if (isSending) return;
    if (!consentGiven) {
      setInput(promptText);
      setErrorBanner(
        "Quick prompt loaded below. Please check the privacy consent box before sending."
      );
      textareaRef.current?.focus();
      return;
    }
    sendMessage(promptText);
  };

  const renderStatusPill = () => {
    if (backendStatus.loading) {
      return (
        <span className="ai-status-pill status-checking">
          <span className="ai-status-dot" />
          Checking AI status...
        </span>
      );
    }
    if (backendStatus.offline) {
      return (
        <span className="ai-status-pill status-offline">
          <span className="ai-status-dot" />
          Backend Offline
        </span>
      );
    }
    if (!backendStatus.available) {
      return (
        <span className="ai-status-pill status-unconfigured">
          <span className="ai-status-dot" />
          AI Not Configured
        </span>
      );
    }
    return (
      <span className="ai-status-pill status-online">
        <span className="ai-status-dot" />
        Online · Groq AI
      </span>
    );
  };

  return (
    <div className="ai-page">
      {/* TOP NAVIGATION */}
      <nav className="navbar ai-top-navbar">
        <div
          className="brand"
          onClick={() => onNavigateHome("overview")}
          style={{ cursor: "pointer" }}
        >
          <div className="brand-icon">🩺</div>
          <div>
            <strong>Swasthya</strong>
            <span>Connect</span>
          </div>
        </div>

        <div className="nav-links">
          <button
            className="nav-link"
            onClick={() => onNavigateHome("overview")}
          >
            🏠 Overview
          </button>

          <button className="nav-link" onClick={onOpenFacilities}>
            🏥 Facilities
          </button>

          <button className="nav-link" onClick={() => onNavigateHome("camps")}>
            🩺 Camps
          </button>

          <button className="nav-link" onClick={() => onNavigateHome("reports")}>
            📋 Reports
          </button>

          <button className="nav-link nav-link-ai active" aria-current="page">
            <AiSparkIcon />
            <span>Swasthya AI</span>
          </button>
        </div>

        <div className="nav-right">
          {isSignedIn ? (
            <button className="signin-button" onClick={onSignOut}>
              Sign Out →
            </button>
          ) : (
            <button className="signin-button" onClick={onOpenSignIn}>
              Sign In →
            </button>
          )}
        </div>
      </nav>

      {/* MAIN CHAT CONTAINER */}
      <main className="ai-shell">
        {/* CHAT HEADER */}
        <header className="ai-header">
          <div className="ai-header-identity">
            <div className="ai-avatar-lg" aria-hidden="true">
              <AiSparkIcon />
            </div>
            <div>
              <div className="ai-title-row">
                <h1>Swasthya AI Guide</h1>
                {renderStatusPill()}
              </div>
              <p className="ai-subtitle">
                Your Personal Health Information Assistant
              </p>
            </div>
          </div>

          <div className="ai-header-actions">
            <button
              type="button"
              className="ai-btn-secondary"
              onClick={handleNewConversation}
              disabled={isSending}
            >
              + New Conversation
            </button>
            <button
              type="button"
              className="ai-btn-ghost"
              onClick={handleClearConversation}
              disabled={isSending || messages.length === 0}
            >
              Clear Conversation
            </button>
          </div>
        </header>

        {/* PRIVACY & CONSENT BAR */}
        <section className="ai-privacy-card" aria-label="Privacy and consent">
          <div className="ai-privacy-text">
            <strong>Privacy &amp; External AI Processing Notice:</strong>{" "}
            Messages you submit are sent to our backend and processed by{" "}
            <span>Groq</span> (an external AI provider) under Groq&apos;s API
            privacy terms. Conversation history is kept only in temporary
            browser memory and is removed when you clear or start a new
            conversation. Do not enter your full name, phone number, exact home
            address, or personal identifiers. Swasthya AI provides general
            health information, not a medical diagnosis.
          </div>

          <label className="ai-consent-label">
            <input
              type="checkbox"
              checked={consentGiven}
              onChange={(e) => {
                setConsentGiven(e.target.checked);
                if (e.target.checked) setErrorBanner("");
              }}
            />
            <span>
              I understand and consent to sending my symptom description to
              Groq AI for informational health guidance.
            </span>
          </label>
        </section>

        {/* MESSAGE THREAD / WELCOME SCREEN */}
        <section className="ai-thread" aria-live="polite">
          {messages.length === 0 ? (
            <div className="ai-welcome">
              <div className="ai-welcome-badge">
                <AiSparkIcon />
                <span>Informational Health Guidance</span>
              </div>
              <h2>How can I help you today?</h2>
              <p>
                Describe what you&apos;re experiencing. Swasthya AI can help you
                understand possible explanations, recognise warning signs and
                identify appropriate next steps.
              </p>

              <div className="ai-quick-grid">
                {QUICK_PROMPTS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="ai-quick-card"
                    onClick={() => handleQuickPrompt(item.prompt)}
                    disabled={isSending}
                  >
                    <span className="ai-quick-icon" aria-hidden="true">
                      {item.icon}
                    </span>
                    <span className="ai-quick-title">{item.title}</span>
                    <span className="ai-quick-arrow" aria-hidden="true">
                      →
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="ai-messages-list">
              {messages.map((msg) => {
                if (msg.role === "user") {
                  return (
                    <div key={msg.id} className="ai-msg-row ai-msg-user">
                      <div className="ai-bubble-user">
                        <p>{msg.text}</p>
                        <span className="ai-msg-time">{msg.timestamp}</span>
                      </div>
                    </div>
                  );
                }

                if (msg.isError) {
                  return (
                    <div key={msg.id} className="ai-msg-row ai-msg-assistant">
                      <div className="ai-avatar-sm" aria-hidden="true">
                        <AiSparkIcon />
                      </div>
                      <div className="ai-bubble-error">
                        <strong>Unable to complete request</strong>
                        <p>{msg.text}</p>
                        <span className="ai-msg-time">{msg.timestamp}</span>
                      </div>
                    </div>
                  );
                }

                if (msg.emergency && msg.emergencyInfo) {
                  return (
                    <div key={msg.id} className="ai-msg-row ai-msg-assistant">
                      <div className="ai-avatar-sm ai-avatar-emergency" aria-hidden="true">
                        !
                      </div>
                      <div className="ai-emergency-card" role="alert">
                        <div className="ai-emergency-header">
                          <span className="ai-emergency-badge">
                            EMERGENCY SAFETY ALERT
                          </span>
                          <h3>{msg.emergencyInfo.title}</h3>
                        </div>
                        <p className="ai-emergency-desc">
                          {msg.emergencyInfo.message}
                        </p>

                        <div className="ai-emergency-actions-row">
                          <a href="tel:112" className="ai-call-112-btn">
                            📞 Call 112 (Emergency India)
                          </a>
                          <button
                            type="button"
                            className="ai-btn-secondary"
                            onClick={onOpenFacilities}
                          >
                            🏥 View Nearby Facilities
                          </button>
                        </div>

                        {msg.emergencyInfo.actions?.length > 0 && (
                          <ul className="ai-emergency-list">
                            {msg.emergencyInfo.actions.map((act, idx) => (
                              <li key={idx}>{act}</li>
                            ))}
                          </ul>
                        )}

                        <p className="ai-disclaimer">{msg.emergencyInfo.note}</p>
                      </div>
                    </div>
                  );
                }

                const reply = msg.reply || {};
                const urgencyMeta =
                  URGENCY_LABELS[reply.urgency] || URGENCY_LABELS.routine;

                return (
                  <div key={msg.id} className="ai-msg-row ai-msg-assistant">
                    <div className="ai-avatar-sm" aria-hidden="true">
                      <AiSparkIcon />
                    </div>
                    <div className="ai-bubble-assistant">
                      <div className="ai-reply-top">
                        <span className={`ai-urgency-badge ${urgencyMeta.className}`}>
                          {urgencyMeta.label}
                        </span>
                        <span className="ai-msg-time">{msg.timestamp}</span>
                      </div>

                      {reply.summary && (
                        <p className="ai-reply-summary">{reply.summary}</p>
                      )}

                      {reply.follow_up_question && (
                        <div className="ai-followup-box">
                          <span className="ai-followup-label">
                            Follow-up Question
                          </span>
                          <p>{reply.follow_up_question}</p>
                        </div>
                      )}

                      <div className="ai-structured-grid">
                        {reply.possible_explanations?.length > 0 && (
                          <div className="ai-info-block">
                            <h4>Possible Explanations</h4>
                            <ul>
                              {reply.possible_explanations.map((item, i) => (
                                <li key={i}>{item}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {reply.warning_signs?.length > 0 && (
                          <div className="ai-info-block ai-info-warning">
                            <h4>Warning Signs to Watch For</h4>
                            <ul>
                              {reply.warning_signs.map((item, i) => (
                                <li key={i}>{item}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {reply.recommended_actions?.length > 0 && (
                          <div className="ai-info-block">
                            <h4>Recommended Next Steps</h4>
                            <ul>
                              {reply.recommended_actions.map((item, i) => (
                                <li key={i}>{item}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {reply.safe_precautions?.length > 0 && (
                          <div className="ai-info-block">
                            <h4>Safe General Precautions</h4>
                            <ul>
                              {reply.safe_precautions.map((item, i) => (
                                <li key={i}>{item}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>

                      <p className="ai-disclaimer">
                        {reply.disclaimer ||
                          "This guidance is for general health information only and is not a medical diagnosis."}
                      </p>
                    </div>
                  </div>
                );
              })}

              {isSending && (
                <div className="ai-msg-row ai-msg-assistant">
                  <div className="ai-avatar-sm" aria-hidden="true">
                    <AiSparkIcon />
                  </div>
                  <div className="ai-typing-bubble">
                    <span className="ai-typing-dots" aria-hidden="true">
                      <span />
                      <span />
                      <span />
                    </span>
                    <span>Swasthya AI is reviewing your message...</span>
                  </div>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>
          )}
        </section>

        {/* COMPOSER */}
        <footer className="ai-composer-wrap">
          {errorBanner && (
            <div className="ai-inline-alert" role="alert">
              {errorBanner}
            </div>
          )}

          <div className="ai-composer">
            <textarea
              ref={textareaRef}
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Describe your symptoms or ask a health question... (Enter to send, Shift + Enter for new line)"
              maxLength={1000}
              disabled={isSending}
              aria-label="Message Swasthya AI"
            />
            <button
              type="button"
              className="ai-send-btn"
              onClick={() => sendMessage()}
              disabled={isSending || !input.trim()}
            >
              {isSending ? "Sending..." : "Send ↑"}
            </button>
          </div>
          <div className="ai-composer-meta">
            <span>
              In an emergency, call <strong>112</strong> immediately rather than
              waiting for an AI reply.
            </span>
            <span>{input.length}/1000</span>
          </div>
        </footer>
      </main>
    </div>
  );
}
