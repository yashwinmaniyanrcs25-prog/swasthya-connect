import { useEffect, useRef, useState } from "react";
import { apiUrl } from "../config/api";

const GOOGLE_CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID || "").trim();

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
    if (!GOOGLE_CLIENT_ID) {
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
        shape: "pill",
        text: "continue_with",
        width: 320,
      });

      setGsiReady(true);
    };

    initGsi();

    return () => {
      cancelled = true;
    };
  }, []);

  if (!GOOGLE_CLIENT_ID) {
    return (
      <div className="google-signin-wrap">
        <button type="button" className="google-fallback-btn" disabled>
          Continue with Google (Configure VITE_GOOGLE_CLIENT_ID)
        </button>
      </div>
    );
  }

  return (
    <div
      className={`google-signin-wrap ${disabled ? "google-signin-disabled" : ""}`}
    >
      <div ref={buttonContainerRef} className="google-gsi-slot" />
      {!gsiReady && (
        <span className="google-loading-hint">Loading Google Sign-In...</span>
      )}
    </div>
  );
}
