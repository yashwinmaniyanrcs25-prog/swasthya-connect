import { useEffect, useRef, useState } from "react";
import { useLanguage } from "../i18n/LanguageContext.jsx";
import {
  cancelLocationBridgeSession,
  connectLocationBridgePhone,
  submitLocationBridgeCoords,
} from "../services/dashboardApi";
import {
  acquireBestPosition,
  evaluateGpsAccuracy,
  formatGpsAccuracy,
} from "../utils/gpsAccuracy";
import "./PhoneLocationSharePage.css";

export default function PhoneLocationSharePage({
  token,
  userProfile,
  onOpenSignIn,
  onDone,
}) {
  const { t } = useLanguage();
  const [step, setStep] = useState("connecting"); // connecting | ready | acquiring | sent | cancelled | error
  const [statusText, setStatusText] = useState("Connecting to your laptop pairing session...");
  const [accuracyText, setAccuracyText] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const cancelWatchRef = useRef(null);

  useEffect(() => {
    return () => {
      cancelWatchRef.current?.();
      cancelWatchRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!userProfile || !token) return;

    let active = true;
    setStep("connecting");
    setErrorMsg("");

    connectLocationBridgePhone(token)
      .then(() => {
        if (!active) return;
        setStep("ready");
        setStatusText("Connected to your laptop. Approve below to share your current location once.");
      })
      .catch((err) => {
        if (!active) return;
        setStep("error");
        setErrorMsg(err?.message || "Unable to connect to the pairing session.");
      });

    return () => {
      active = false;
    };
  }, [token, userProfile]);

  const handleApproveAndShare = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setStep("error");
      setErrorMsg("Geolocation is not supported by this mobile browser.");
      return;
    }

    setStep("acquiring");
    setErrorMsg("");
    setStatusText("Acquiring best device GPS reading...");

    cancelWatchRef.current?.();
    cancelWatchRef.current = acquireBestPosition({
      geolocation: navigator.geolocation,
      onProgress: (pos) => {
        const acc = pos?.coords?.accuracy;
        if (typeof acc === "number") {
          const check = evaluateGpsAccuracy(acc);
          setAccuracyText(`${check.formattedAccuracy} (${check.label})`);
          setStatusText("Refining GPS accuracy...");
        }
      },
      onComplete: async (pos) => {
        cancelWatchRef.current = null;
        const check = evaluateGpsAccuracy(pos.coords.accuracy);
        setAccuracyText(`${check.formattedAccuracy} (${check.label})`);
        setStatusText("Sending location securely to your laptop...");

        try {
          await submitLocationBridgeCoords(token, {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: pos.coords.accuracy,
            timestamp: pos.timestamp || Date.now(),
          });
          setStep("sent");
          setStatusText(
            "Location shared successfully with your laptop. Geolocation monitoring has stopped."
          );
        } catch (err) {
          setStep("error");
          setErrorMsg(err?.message || "Failed to send location to your laptop.");
        }
      },
      onError: (geoErr) => {
        cancelWatchRef.current = null;
        setStep("error");
        if (geoErr?.code === 1 || geoErr?.code === geoErr?.PERMISSION_DENIED) {
          setErrorMsg("Location permission was denied on your phone.");
        } else if (geoErr?.code === 3 || geoErr?.code === geoErr?.TIMEOUT) {
          setErrorMsg("Phone GPS timed out. Please move near a window or outdoors and retry.");
        } else {
          setErrorMsg("Unable to read your phone's current location.");
        }
      },
    });
  };

  const handleCancel = async () => {
    cancelWatchRef.current?.();
    cancelWatchRef.current = null;
    try {
      await cancelLocationBridgeSession(token);
    } catch {
      // ignore if already expired
    }
    setStep("cancelled");
    setStatusText("Location sharing was cancelled and the pairing token has been invalidated.");
  };

  return (
    <div className="phone-share-page">
      <div className="phone-share-card">
        <div className="phone-share-badge">SWASTHYACONNECT LOCATION BRIDGE</div>
        <h1>{t("phoneShare.title")}</h1>

        {!userProfile ? (
          <div className="phone-share-body">
            <p>
              Sign in with the <strong>same SwasthyaConnect account</strong> used on your
              laptop to securely send your phone&apos;s GPS coordinates.
            </p>
            <button type="button" className="primary-button" onClick={onOpenSignIn}>
              Sign In to Continue →
            </button>
          </div>
        ) : (
          <div className="phone-share-body">
            <p className="phone-share-account">
              Signed in as <strong>{userProfile.name || userProfile.email}</strong>
            </p>

            {errorMsg ? (
              <div className="phone-share-alert error" role="alert">
                {errorMsg}
              </div>
            ) : (
              <div className="phone-share-status">
                <strong>Status:</strong> {statusText}
                {accuracyText && (
                  <div className="phone-share-accuracy">
                    Current reading accuracy: <strong>{accuracyText}</strong>
                  </div>
                )}
              </div>
            )}

            {step === "ready" && (
              <>
                <p className="phone-share-privacy">
                  Your coordinates are transferred once over HTTPS to your laptop session
                  and are never permanently stored or sent to the AI assistant.
                </p>
                <div className="phone-share-actions">
                  <button
                    type="button"
                    className="primary-button"
                    onClick={handleApproveAndShare}
                  >
                    📍 Approve &amp; Share My Current Location
                  </button>
                  <button
                    type="button"
                    className="phone-share-cancel-btn"
                    onClick={handleCancel}
                  >
                    Cancel Sharing
                  </button>
                </div>
              </>
            )}

            {step === "acquiring" && (
              <div className="phone-share-actions">
                <button
                  type="button"
                  className="phone-share-cancel-btn"
                  onClick={handleCancel}
                >
                  Cancel &amp; Stop GPS
                </button>
              </div>
            )}

            {(step === "sent" || step === "cancelled" || step === "error") && (
              <div className="phone-share-actions">
                {step === "error" && (
                  <button
                    type="button"
                    className="primary-button"
                    onClick={handleApproveAndShare}
                  >
                    Retry GPS Share
                  </button>
                )}
                <button type="button" className="phone-share-cancel-btn" onClick={onDone}>
                  Open SwasthyaConnect Facilities
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

void formatGpsAccuracy;
