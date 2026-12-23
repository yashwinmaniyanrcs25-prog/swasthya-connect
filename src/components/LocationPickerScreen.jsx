import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { acquireBestPosition } from "../utils/gpsAccuracy";
import TactileButton from "./ui/TactileButton";
import { PinIcon } from "./ui/MonoIcons";
import { useLanguage } from "../i18n/LanguageContext.jsx";

const DEFAULT_CENTER = { lat: 11.5048, lng: 77.2385 }; // Sathyamangalam, Tamil Nadu

export default function LocationPickerScreen({
  initialCoords = null,
  initialLabel = "",
  onConfirm,
  onCancel,
}) {
  const { t } = useLanguage();
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const markerRef = useRef(null);
  const cancelWatchRef = useRef(null);

  const [selectedCoords, setSelectedCoords] = useState(initialCoords);
  const [address, setAddress] = useState(initialLabel || "");
  const [geocoding, setGeocoding] = useState(false);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState("");
  const [tileWarning, setTileWarning] = useState(false);

  const reverseGeocode = async (lat, lng) => {
    setGeocoding(true);
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
          lat
        )}&lon=${encodeURIComponent(lng)}`,
        { headers: { Accept: "application/json" } }
      );
      if (!res.ok) throw new Error("Reverse geocoding unavailable");
      const data = await res.json();
      if (data?.display_name) {
        setAddress(data.display_name);
      } else {
        setAddress(`${lat.toFixed(5)}, ${lng.toFixed(5)}`);
      }
    } catch {
      setAddress(`${lat.toFixed(5)}, ${lng.toFixed(5)}`);
    } finally {
      setGeocoding(false);
    }
  };

  const placeMarker = (lat, lng, shouldCenter = false) => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (markerRef.current) {
      markerRef.current.setLatLng([lat, lng]);
    } else {
      markerRef.current = L.circleMarker([lat, lng], {
        radius: 10,
        color: "#ffffff",
        weight: 3,
        fillColor: "#080808",
        fillOpacity: 1,
      }).addTo(map);
    }

    if (shouldCenter) {
      map.setView([lat, lng], Math.max(map.getZoom(), 14));
    }
  };

  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return undefined;

    const startCenter = initialCoords || DEFAULT_CENTER;
    const map = L.map(mapContainerRef.current, {
      center: [startCenter.lat, startCenter.lng],
      zoom: initialCoords ? 14 : 12,
      zoomControl: true,
    });

    const tileLayer = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap contributors",
    });
    tileLayer.on("tileerror", () => setTileWarning(true));
    tileLayer.addTo(map);

    map.on("click", (e) => {
      const { lat, lng } = e.latlng;
      setGeoError("");
      setSelectedCoords({ lat, lng });
      placeMarker(lat, lng, false);
      reverseGeocode(lat, lng);
    });

    mapInstanceRef.current = map;

    if (initialCoords) {
      placeMarker(initialCoords.lat, initialCoords.lng, true);
    }

    setTimeout(() => {
      map.invalidateSize();
    }, 100);

    return () => {
      if (cancelWatchRef.current) {
        cancelWatchRef.current();
        cancelWatchRef.current = null;
      }
      map.remove();
      mapInstanceRef.current = null;
      markerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleUseCurrentLocation = () => {
    setGeoError("");
    if (!navigator.geolocation) {
      setGeoError("Geolocation is not supported by your browser. Click directly on the map instead.");
      return;
    }

    setLocating(true);
    if (cancelWatchRef.current) cancelWatchRef.current();

    cancelWatchRef.current = acquireBestPosition({
      onUpdate: (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        setSelectedCoords({ lat, lng });
        placeMarker(lat, lng, true);
      },
      onComplete: (pos) => {
        setLocating(false);
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        setSelectedCoords({ lat, lng });
        placeMarker(lat, lng, true);
        reverseGeocode(lat, lng);
      },
      onError: (err) => {
        setLocating(false);
        setGeoError(
          err?.message || "Unable to read your location. Please click directly on the map."
        );
      },
    });
  };

  const handleConfirm = () => {
    if (!selectedCoords) {
      setGeoError("Please click on the map to select a location before confirming.");
      return;
    }
    const label = (address || "").trim() || `${selectedCoords.lat.toFixed(5)}, ${selectedCoords.lng.toFixed(5)}`;
    onConfirm?.({
      lat: selectedCoords.lat,
      lng: selectedCoords.lng,
      label: label.slice(0, 120),
    });
  };

  return (
    <div className="rhc-map-screen">
      <div className="rhc-map-header">
        <div>
          <span className="section-label">{t("common.location")}</span>
          <h1>{t("locationPicker.title")}</h1>
          <p>{t("locationPicker.subtitle")}</p>
        </div>

        <TactileButton
          type="button"
          variant="secondary"
          size="md"
          loading={locating}
          disabled={locating}
          onClick={handleUseCurrentLocation}
        >
          <PinIcon size={15} />
          <span>{locating ? t("common.loading") : t("locationPicker.useMyLocation")}</span>
        </TactileButton>
      </div>

      {tileWarning && (
        <div className="rhc-notice-card" role="status">
          Map tiles could not be loaded completely. You can still click on the map area
          or press Cancel to type your location manually.
        </div>
      )}

      {geoError && (
        <div className="rhc-alert-banner" role="alert">
          {geoError}
        </div>
      )}

      <div className="rhc-map-canvas-wrap">
        <div
          ref={mapContainerRef}
          className="rhc-leaflet-map"
          aria-label="Interactive location selection map"
        />
      </div>

      <div className="rhc-map-footer-card">
        <div className="rhc-map-selection-info">
          <span className="rhc-selection-label">{t("common.location")}</span>
          {selectedCoords ? (
            <>
              <strong className="rhc-selection-address">
                {geocoding ? t("locationPicker.loadingAddress") : address || t("common.location")}
              </strong>
              <span className="rhc-selection-coords">
                {t("concerns.selectedCoordinates")}: {selectedCoords.lat.toFixed(5)}, {selectedCoords.lng.toFixed(5)}
              </span>
            </>
          ) : (
            <span className="rhc-selection-placeholder">
              {t("locationPicker.noLocationSelected")}
            </span>
          )}
        </div>

        <div className="rhc-map-actions">
          <TactileButton
            type="button"
            variant="primary"
            size="lg"
            disabled={!selectedCoords || geocoding}
            onClick={handleConfirm}
          >
            {t("locationPicker.confirmButton")} →
          </TactileButton>
          <TactileButton
            type="button"
            variant="secondary"
            size="lg"
            onClick={onCancel}
          >
            {t("locationPicker.cancelButton")}
          </TactileButton>
        </div>
      </div>
    </div>
  );
}
