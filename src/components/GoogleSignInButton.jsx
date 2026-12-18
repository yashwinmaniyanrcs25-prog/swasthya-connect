import { useEffect, useRef, useState } from "react";
import { apiUrl } from "../config/api";
import { isDemoModeEnabled } from "../config/demoMode.js";
import { handleDemoAuthRequest } from "../demo/demoApiHandler.js";

const GOOGLE_CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID || "").trim();

function GoogleGLogo() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

export default function GoogleSignInButton({
  role,
  disabled,
  onLoadingChange,
  onSuccess,
  onError,
}) {
  const buttonContainerRef = useRef(null);
  const [gsiReady, setGsiReady] = useState(false);

  const callbacksRef = useRef({ onLoadingChange, onSuccess, onError, role });
  callbacksRef.current = { onLoadingChange, onSuccess, onError, role };

  useEffect(() => {
    if (isDemoModeEnabled() || !GOOGLE_CLIENT_ID) {
      return undefined;
    }

    let cancelled = false;
    let attempts = 0;

    const initGsi = () => {
      if (cancelled) return;
      const gsi = window.google?.accounts?.id;
      if (!gsi || !buttonContainerRef.current) {
        if (attempts < 30) {
          attempts += 1;
          setTimeout(initGsi, 200);
        }
        return;
      }

      gsi.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: async (response) => {
          const {
            onLoadingChange: setBusy,
            onSuccess: handleSuccess,
            onError: handleError,
            role: currentRole,
          } = callbacksRef.current;

          if (!response?.credential) {
            handleError?.("Google Sign-In did not return a credential.");
            return;
          }

          try {
            setBusy?.(true);
            const res = await fetch(apiUrl("/auth/google"), {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "X-Requested-With": "XMLHttpRequest",
              },
              body: JSON.stringify({
                idToken: response.credential,
                role: currentRole,
              }),
            });

            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.success) {
              throw new Error(
                data.message || "Google Sign-In failed. Please try again."
              );
            }

            handleSuccess?.(data);
          } catch (err) {
            handleError?.(
              err?.message || "Unable to complete Google Sign-In right now."
            );
          } finally {
            setBusy?.(false);
          }
        },
      });

      buttonContainerRef.current.innerHTML = "";
      gsi.renderButton(buttonContainerRef.current, {
        theme: "filled_black",
        size: "large",
        shape: "rectangular",
        text: "continue_with",
        width: 440,
      });

      setGsiReady(true);
    };

    initGsi();

    return () => {
      cancelled = true;
    };
  }, []);

  const demoActive = isDemoModeEnabled();

  if (demoActive) {
    return (
      <div className="google-signin-wrap">
        <button
          type="button"
          className="google-custom-btn"
          disabled={disabled}
          onClick={() => {
            const res = handleDemoAuthRequest("/auth/google", { role: role || "member" });
            if (res.ok) {
              onSuccess?.({
                ...res.data,
                message: "Signed in with Demo Google Account.",
              });
            } else {
              onError?.(res.data?.message || "Demo Google Sign-In unavailable.");
            }
          }}
        >
          <span className="google-custom-logo">
            <GoogleGLogo />
          </span>
          <span className="google-custom-label">
            Continue with Google (Demo Mode)
          </span>
        </button>
      </div>
    );
  }

  if (!GOOGLE_CLIENT_ID) {
    return (
      <div className="google-signin-wrap">
        <button type="button" className="google-custom-btn" disabled>
          <span className="google-custom-logo">
            <GoogleGLogo />
          </span>
          <span className="google-custom-label">
            Continue with Google (Configure VITE_GOOGLE_CLIENT_ID)
          </span>
        </button>
      </div>
    );
  }

  return (
    <div
      className={`google-signin-wrap ${disabled ? "google-signin-disabled" : ""}`}
    >
      <div className="google-custom-btn" role="presentation">
        <span className="google-custom-logo">
          <GoogleGLogo />
        </span>
        <span className="google-custom-label">
          {gsiReady ? "Continue with Google" : "Loading Google Sign-In..."}
        </span>
        <div
          ref={buttonContainerRef}
          className="google-gsi-overlay"
          aria-label="Continue with Google"
        />
      </div>
    </div>
  );
}
