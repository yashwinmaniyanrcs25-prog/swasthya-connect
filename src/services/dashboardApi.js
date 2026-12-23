import { apiUrl } from "../config/api.js";
import { isDemoModeEnabled } from "../config/demoMode.js";
import {
  handleDemoDashboardRequest,
  handleDemoDocumentDownload,
  handleDemoDocumentUpload,
} from "../demo/demoApiHandler.js";

function getAuthHeaders(extra = {}) {
  const token = sessionStorage.getItem("swasthya_session_token") || "";
  return {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
}

async function requestJson(path, options = {}) {
  if (isDemoModeEnabled()) {
    return handleDemoDashboardRequest(path, options);
  }

  const response = await fetch(apiUrl(path), {
    ...options,
    headers: getAuthHeaders(options.headers || {}),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.success === false) {
    const err = new Error(data.message || `Request failed (${response.status})`);
    err.status = response.status;
    err.code = data.code;
    throw err;
  }
  return data;
}

export function fetchDashboardOverview(signal) {
  return requestJson("/api/dashboard/overview", { method: "GET", signal });
}

export function fetchDashboardStatistics(signal) {
  return requestJson("/api/dashboard/statistics", { method: "GET", signal });
}

export function fetchUserProfile(signal) {
  return requestJson("/api/users/profile", { method: "GET", signal });
}

export function fetchFacilities({ search = "", type = "All", activeOnly = false } = {}, signal) {
  const params = new URLSearchParams();
  if (search.trim()) params.set("search", search.trim());
  if (type && type !== "All") params.set("type", type);
  if (activeOnly) params.set("activeOnly", "true");
  const qs = params.toString();
  return requestJson(`/api/facilities${qs ? `?${qs}` : ""}`, { method: "GET", signal });
}

export function createFacility(payload) {
  return requestJson("/api/facilities", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateFacility(id, payload) {
  return requestJson(`/api/facilities/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function deleteFacility(id) {
  return requestJson(`/api/facilities/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function fetchCamps(signal) {
  return requestJson("/api/camps", { method: "GET", signal });
}

export function createCamp(payload) {
  return requestJson("/api/camps", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateCamp(id, payload) {
  return requestJson(`/api/camps/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function deleteCamp(id) {
  return requestJson(`/api/camps/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function fetchReports(signal) {
  return requestJson("/api/reports", { method: "GET", signal });
}

export function createReport(payload) {
  return requestJson("/api/reports", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateReportStatus(id, statusOrPayload) {
  const body =
    typeof statusOrPayload === "string"
      ? { status: statusOrPayload }
      : statusOrPayload || {};
  return requestJson(`/api/reports/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function deleteReport(id) {
  return requestJson(`/api/reports/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function fetchHealthRecords(signal) {
  return requestJson("/api/health-records", { method: "GET", signal });
}

export function createHealthRecord(payload) {
  return requestJson("/api/health-records", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function deleteHealthRecord(id) {
  return requestJson(`/api/health-records/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function fetchNotifications(signal) {
  return requestJson("/api/notifications", { method: "GET", signal });
}

export function markNotificationRead(id) {
  return requestJson(`/api/notifications/${encodeURIComponent(id)}/read`, {
    method: "PATCH",
  });
}

export function fetchNearbyFacilitiesStatus(signal) {
  return requestJson("/api/nearby-facilities/status", { method: "GET", signal });
}

export function fetchNearbyFacilitiesByCoords({ lat, lng, radius = 5000, type = "hospitals" }, signal) {
  const params = new URLSearchParams({
    lat: String(lat),
    lng: String(lng),
    radius: String(radius),
    type,
  });
  return requestJson(`/api/nearby-facilities?${params.toString()}`, { method: "GET", signal });
}

export function fetchNearbyFacilitiesByLocation({ location, radius = 5000, type = "hospitals" }, signal) {
  const params = new URLSearchParams({
    location: location.trim(),
    radius: String(radius),
    type,
  });
  return requestJson(`/api/nearby-facilities/search?${params.toString()}`, { method: "GET", signal });
}

export function createLocationBridgeSession() {
  return requestJson("/api/location-bridge/create", { method: "POST" });
}

export function pollLocationBridgeStatus(token, signal) {
  return requestJson(`/api/location-bridge/${encodeURIComponent(token)}/status`, {
    method: "GET",
    signal,
  });
}

export function connectLocationBridgePhone(token) {
  return requestJson(`/api/location-bridge/${encodeURIComponent(token)}/connect`, {
    method: "POST",
  });
}

export function submitLocationBridgeCoords(token, payload) {
  return requestJson(`/api/location-bridge/${encodeURIComponent(token)}/submit`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function cancelLocationBridgeSession(token) {
  return requestJson(`/api/location-bridge/${encodeURIComponent(token)}`, {
    method: "DELETE",
  });
}

export function fetchAppointments({ status = "", date = "" } = {}, signal) {
  const params = new URLSearchParams();
  if (status && status !== "All") params.set("status", status);
  if (date) params.set("date", date);
  const qs = params.toString();
  return requestJson(`/api/appointments${qs ? `?${qs}` : ""}`, { method: "GET", signal });
}

export function createAppointment(payload) {
  return requestJson("/api/appointments", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateAppointmentStatus(id, { status, rejectionReason = "" }) {
  return requestJson(`/api/appointments/${encodeURIComponent(id)}/status`, {
    method: "PATCH",
    body: JSON.stringify({ status, rejectionReason }),
  });
}

export function cancelAppointment(id) {
  return requestJson(`/api/appointments/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function fetchCampRegistrations({ campId = "", status = "" } = {}, signal) {
  const params = new URLSearchParams();
  if (campId) params.set("campId", campId);
  if (status && status !== "All") params.set("status", status);
  const qs = params.toString();
  return requestJson(`/api/camp-registrations${qs ? `?${qs}` : ""}`, { method: "GET", signal });
}

export function createCampRegistration(payload) {
  return requestJson("/api/camp-registrations", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateCampRegistrationStatus(id, status) {
  return requestJson(`/api/camp-registrations/${encodeURIComponent(id)}/status`, {
    method: "PATCH",
    body: JSON.stringify({ status }),
  });
}

export function cancelCampRegistration(id) {
  return requestJson(`/api/camp-registrations/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function fetchHealthTimeline(
  { type = "all", startDate = "", endDate = "", search = "", limit = 50, offset = 0 } = {},
  signal
) {
  const params = new URLSearchParams();
  if (type && type !== "all") params.set("type", type);
  if (startDate) params.set("startDate", startDate);
  if (endDate) params.set("endDate", endDate);
  if (search.trim()) params.set("search", search.trim());
  if (limit) params.set("limit", String(limit));
  if (offset) params.set("offset", String(offset));
  const qs = params.toString();
  return requestJson(`/api/health-timeline${qs ? `?${qs}` : ""}`, { method: "GET", signal });
}

export function fetchReminders({ status = "all", type = "all" } = {}, signal) {
  const params = new URLSearchParams();
  if (status && status !== "all") params.set("status", status);
  if (type && type !== "all") params.set("type", type);
  const qs = params.toString();
  return requestJson(`/api/reminders${qs ? `?${qs}` : ""}`, { method: "GET", signal });
}

export function createReminder(payload) {
  return requestJson("/api/reminders", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateReminder(id, payload) {
  return requestJson(`/api/reminders/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function cancelReminder(id) {
  return requestJson(`/api/reminders/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function fetchFeedbackComplaints(
  { type = "all", category = "all", facilityId = "All", status = "All" } = {},
  signal
) {
  const params = new URLSearchParams();
  if (type && type !== "all") params.set("type", type);
  if (category && category !== "all") params.set("category", category);
  if (facilityId && facilityId !== "All") params.set("facilityId", facilityId);
  if (status && status !== "All") params.set("status", status);
  const qs = params.toString();
  return requestJson(`/api/feedback-complaints${qs ? `?${qs}` : ""}`, {
    method: "GET",
    signal,
  });
}

export function createFeedbackComplaint(payload) {
  return requestJson("/api/feedback-complaints", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateFeedbackComplaintStatus(id, payload) {
  return requestJson(`/api/feedback-complaints/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function addFeedbackComplaintResponse(id, message) {
  return requestJson(`/api/feedback-complaints/${encodeURIComponent(id)}/responses`, {
    method: "POST",
    body: JSON.stringify({ message }),
  });
}

export function withdrawFeedbackComplaint(id) {
  return requestJson(`/api/feedback-complaints/${encodeURIComponent(id)}/withdraw`, {
    method: "POST",
  });
}

export function fetchFamilyProfiles(signal) {
  return requestJson("/api/family-profiles", { method: "GET", signal });
}

export function createFamilyProfile(payload) {
  return requestJson("/api/family-profiles", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateFamilyProfile(id, payload) {
  return requestJson(`/api/family-profiles/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function deleteFamilyProfile(id) {
  return requestJson(`/api/family-profiles/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function sendFamilyInvitation(profileId, invitedEmail) {
  return requestJson(`/api/family-profiles/${encodeURIComponent(profileId)}/invitations`, {
    method: "POST",
    body: JSON.stringify({ invitedEmail }),
  });
}

export function fetchFamilyInvitations(signal) {
  return requestJson("/api/family-invitations", { method: "GET", signal });
}

export function respondToFamilyInvitation(invitationId, { action, approvedCategories = [] }) {
  return requestJson(`/api/family-invitations/${encodeURIComponent(invitationId)}/respond`, {
    method: "PATCH",
    body: JSON.stringify({ action, approvedCategories }),
  });
}

export function fetchFamilySharingPermissions(profileId, signal) {
  return requestJson(`/api/family-profiles/${encodeURIComponent(profileId)}/sharing-permissions`, {
    method: "GET",
    signal,
  });
}

export function updateFamilySharingPermissions(profileId, allowedCategories) {
  return requestJson(`/api/family-profiles/${encodeURIComponent(profileId)}/sharing-permissions`, {
    method: "PATCH",
    body: JSON.stringify({ allowedCategories }),
  });
}

export function revokeFamilySharingPermission(profileId, permissionId) {
  return requestJson(
    `/api/family-profiles/${encodeURIComponent(profileId)}/sharing-permissions/${encodeURIComponent(permissionId)}`,
    { method: "DELETE" }
  );
}

export function fetchSharedFamilyHealthRecords(profileId, signal) {
  return requestJson(
    `/api/family-profiles/${encodeURIComponent(profileId)}/shared-health-records`,
    { method: "GET", signal }
  );
}

export function fetchEmergencyContacts(signal) {
  return requestJson("/api/emergency-contacts", { method: "GET", signal });
}

export function createEmergencyContact(payload) {
  return requestJson("/api/emergency-contacts", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateEmergencyContact(id, payload) {
  return requestJson(`/api/emergency-contacts/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function deleteEmergencyContact(id) {
  return requestJson(`/api/emergency-contacts/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function fetchHealthEducation(
  { category = "All", language = "en", search = "", featured = false } = {},
  signal
) {
  const params = new URLSearchParams();
  if (category && category !== "All") params.set("category", category);
  if (language) params.set("language", language);
  if (search.trim()) params.set("search", search.trim());
  if (featured) params.set("featured", "true");
  const qs = params.toString();
  return requestJson(`/api/health-education${qs ? `?${qs}` : ""}`, {
    method: "GET",
    signal,
  });
}

// ==========================================
// PHASE 7: ADMIN & COMMUNITY AWARENESS APIS
// ==========================================

export function fetchAdminOverview(signal) {
  return requestJson("/api/admin/overview", { method: "GET", signal });
}

export function fetchAdminUsers(params = {}, signal) {
  const qs = new URLSearchParams(params).toString();
  return requestJson(`/api/admin/users${qs ? `?${qs}` : ""}`, { method: "GET", signal });
}

export function updateAdminUserStatus(id, accountStatus) {
  return requestJson(`/api/admin/users/${encodeURIComponent(id)}/status`, {
    method: "PATCH",
    body: JSON.stringify({ accountStatus }),
  });
}

export function reviewAdminWorker(id, { approvalStatus, rejectionReason = "" }) {
  return requestJson(`/api/admin/workers/${encodeURIComponent(id)}/approval`, {
    method: "PATCH",
    body: JSON.stringify({ approvalStatus, rejectionReason }),
  });
}

export function fetchAdminFacilities(params = {}, signal) {
  const qs = new URLSearchParams(params).toString();
  return requestJson(`/api/admin/facilities${qs ? `?${qs}` : ""}`, { method: "GET", signal });
}

export function verifyAdminFacility(id, payload) {
  return requestJson(`/api/admin/facilities/${encodeURIComponent(id)}/verify`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function fetchAdminEducation(signal) {
  return requestJson("/api/admin/education", { method: "GET", signal });
}

export function createAdminEducation(payload) {
  return requestJson("/api/admin/education", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateAdminEducation(id, payload) {
  return requestJson(`/api/admin/education/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function fetchAdminAuditLogs(signal) {
  return requestJson("/api/admin/audit-logs", { method: "GET", signal });
}

export function fetchAdminCampaigns(signal) {
  return requestJson("/api/admin/campaigns", { method: "GET", signal });
}

export function createAdminCampaign(payload) {
  return requestJson("/api/admin/campaigns", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateAdminCampaign(id, payload) {
  return requestJson(`/api/admin/campaigns/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function fetchAwarenessCampaigns(params = {}, signal) {
  const qs = new URLSearchParams(params).toString();
  return requestJson(`/api/campaigns${qs ? `?${qs}` : ""}`, { method: "GET", signal });
}

export function fetchMyCampaignRegistrations(signal) {
  return requestJson("/api/campaign-registrations/me", { method: "GET", signal });
}

export function registerForCampaign(campaignId) {
  return requestJson(`/api/campaigns/${encodeURIComponent(campaignId)}/register`, {
    method: "POST",
  });
}

export function cancelCampaignRegistration(campaignId) {
  return requestJson(`/api/campaigns/${encodeURIComponent(campaignId)}/register`, {
    method: "DELETE",
  });
}

export function fetchWorkerCampaigns(signal) {
  return requestJson("/api/worker/campaigns", { method: "GET", signal });
}

export function fetchWorkerCampaignRegistrations(campaignId, signal) {
  return requestJson(`/api/worker/campaigns/${encodeURIComponent(campaignId)}/registrations`, {
    method: "GET",
    signal,
  });
}

export function updateWorkerCampaignAttendance(campaignId, regId, status) {
  return requestJson(
    `/api/worker/campaigns/${encodeURIComponent(campaignId)}/registrations/${encodeURIComponent(regId)}`,
    { method: "PATCH", body: JSON.stringify({ status }) }
  );
}

// ==========================================
// PHASE 8: MEDICAL DOCUMENT VAULT APIS
// ==========================================

export function fetchMedicalDocuments({ category = "All", search = "", sort = "newest" } = {}, signal) {
  const params = new URLSearchParams();
  if (category && category !== "All") params.set("category", category);
  if (search.trim()) params.set("search", search.trim());
  if (sort) params.set("sort", sort);
  const qs = params.toString();
  return requestJson(`/api/documents${qs ? `?${qs}` : ""}`, { method: "GET", signal });
}

export function uploadMedicalDocument({ file, displayName, category, onProgress }) {
  if (isDemoModeEnabled()) {
    return handleDemoDocumentUpload({ file, displayName, category, onProgress });
  }

  return new Promise((resolve, reject) => {
    const token = sessionStorage.getItem("swasthya_session_token") || "";
    const xhr = new XMLHttpRequest();
    xhr.open("POST", apiUrl("/api/documents"));
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.setRequestHeader("X-Original-Filename", encodeURIComponent(file.name || "document"));
    xhr.setRequestHeader("X-Display-Name", encodeURIComponent(displayName || file.name || "document"));
    xhr.setRequestHeader("X-Document-Category", category || "Other Medical Documents");

    if (xhr.upload && typeof onProgress === "function") {
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable) {
          onProgress(Math.round((ev.loaded / ev.total) * 100));
        }
      };
    }

    xhr.onload = () => {
      let data = {};
      try {
        data = JSON.parse(xhr.responseText || "{}");
      } catch {
        data = {};
      }
      if (xhr.status >= 200 && xhr.status < 300 && data.success !== false) {
        resolve(data);
      } else {
        reject(new Error(data.message || `Upload failed (${xhr.status})`));
      }
    };

    xhr.onerror = () => reject(new Error("Network error during document upload."));
    xhr.onabort = () => reject(new Error("Upload was cancelled."));
    xhr.send(file);
  });
}

export function updateMedicalDocument(id, payload) {
  return requestJson(`/api/documents/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function deleteMedicalDocument(id) {
  return requestJson(`/api/documents/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export async function downloadMedicalDocument(id, fallbackFilename = "document") {
  if (isDemoModeEnabled()) {
    handleDemoDocumentDownload(id, fallbackFilename);
    return;
  }

  const token = sessionStorage.getItem("swasthya_session_token") || "";
  const response = await fetch(apiUrl(`/api/documents/${encodeURIComponent(id)}/download`), {
    method: "GET",
    cache: "no-store",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    const errData = await response.json().catch(() => ({}));
    throw new Error(errData.message || `Download failed (${response.status})`);
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = fallbackFilename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function fetchCommunityAnalytics(signal) {
  return requestJson("/api/community/analytics", { method: "GET", signal });
}

export function analyzeMedicalDocument(id, { consent = false, preferredLanguage = "en" } = {}) {
  return requestJson(`/api/documents/${encodeURIComponent(id)}/analyze`, {
    method: "POST",
    body: JSON.stringify({ consent, preferredLanguage }),
  });
}

export function fetchMedicalDocumentAnalysis(id, signal) {
  return requestJson(`/api/documents/${encodeURIComponent(id)}/analysis`, {
    method: "GET",
    cache: "no-store",
    signal,
  });
}
