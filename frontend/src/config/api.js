// frontend/src/config/api.js
/**
 * TruthLens Resilient API Configuration & Dynamic Backend Discovery
 * =================================================================
 * Provides robust URL resolution across local development, Render, Vercel,
 * and custom cloud deployments.
 *
 * Features:
 * - Protocol & Render domain enforcement (e.g. bare 'truthlens-api-vdja' -> 'https://truthlens-api-vdja.onrender.com')
 * - Runtime override via localStorage or URL query parameter (?apiUrl=...)
 * - Pre-emptive backend wake-up ping for Render Free Tier cold starts
 * - Smart cold-start waiting: polls /api/health up to ~75s when waking from Render sleep
 *   before replaying the actual upload request
 */

const STORAGE_KEY = "TRUTHLENS_API_URL";

export const isLocalhost = Boolean(
  typeof window !== "undefined" &&
  (window.location.hostname === "localhost" ||
   window.location.hostname === "127.0.0.1" ||
   window.location.hostname === "[::1]" ||
   window.location.hostname.match(/^127(?:\.(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)){3}$/))
);

/**
 * Sanitizes and normalizes an API URL.
 * - Trims whitespace and removes trailing slashes
 * - Appends .onrender.com for bare Render service hostnames
 * - Prepends https:// (or http:// on localhost) if protocol is omitted
 * - Upgrades http:// to https:// on HTTPS pages (avoiding Mixed Content)
 */
export const sanitizeUrl = (rawUrl) => {
  if (!rawUrl || typeof rawUrl !== "string") return "";
  let clean = rawUrl.trim().replace(/\/+$/, "");
  if (!clean) return "";

  // If host has no dot and is not localhost (e.g. Render internal host name 'truthlens-api-vdja'), append .onrender.com
  const hostPart = clean.replace(/^https?:\/\//i, "").split("/")[0].split(":")[0];
  if (hostPart && !hostPart.includes(".") && !hostPart.includes("localhost") && !hostPart.includes("127.0.0.1")) {
    clean = clean.replace(hostPart, `${hostPart}.onrender.com`);
  }

  // If protocol is missing, add proper protocol
  if (!/^https?:\/\//i.test(clean)) {
    clean = (isLocalhost ? "http://" : "https://") + clean;
  }

  // Upgrade http:// to https:// on HTTPS origins unless targeting localhost
  if (
    typeof window !== "undefined" &&
    window.location.protocol === "https:" &&
    clean.startsWith("http://") &&
    !clean.includes("localhost") &&
    !clean.includes("127.0.0.1")
  ) {
    clean = clean.replace(/^http:\/\//i, "https://");
  }

  return clean;
};

/**
 * Derives potential backend candidate URLs based on current environment.
 */
export const getBackendCandidates = () => {
  const candidates = [];
  const add = (u) => {
    const s = sanitizeUrl(u);
    if (s && !candidates.includes(s)) candidates.push(s);
  };

  if (typeof window !== "undefined") {
    // 1. URL search param: ?apiUrl=... or ?api=...
    try {
      const params = new URLSearchParams(window.location.search);
      const queryApi = params.get("apiUrl") || params.get("api");
      if (queryApi) {
        add(queryApi);
        try { localStorage.setItem(STORAGE_KEY, sanitizeUrl(queryApi)); } catch (_) {}
      }
    } catch (_) {}

    // 2. Runtime global injection
    if (window.__TRUTHLENS_API_URL__) {
      add(window.__TRUTHLENS_API_URL__);
    }

    // 3. User override in localStorage
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) add(stored);
    } catch (_) {}
  }

  // 4. Build-time environment variables
  const envVar =
    process.env.REACT_APP_API_BASE_URL ||
    process.env.REACT_APP_API_URL ||
    process.env.VITE_API_BASE_URL;
  if (envVar) add(envVar);

  // 5. Render verified cloud backend & localhost fallback
  if (typeof window !== "undefined" && window.location.hostname.includes(".onrender.com")) {
    add("https://truthlens-api-vdja.onrender.com");
  } else if (isLocalhost) {
    const localHost = (typeof window !== "undefined" && window.location.hostname) || "localhost";
    add(`http://${localHost}:8000`);
    add("http://localhost:8000");
    add("http://127.0.0.1:8000");
  } else {
    add("https://truthlens-api-vdja.onrender.com");
  }

  return candidates;
};

/**
 * Resolves the primary API base URL.
 */
export const resolveInitialApiBaseUrl = () => {
  const candidates = getBackendCandidates();
  return candidates.length > 0 ? candidates[0] : (isLocalhost ? "http://localhost:8000" : "");
};

// Mutable live export for backward compatibility with existing imports
export let API_BASE_URL = resolveInitialApiBaseUrl();

/**
 * Returns the currently active sanitized API base URL.
 */
export const getApiBaseUrl = () => API_BASE_URL;

/**
 * Updates the active API base URL and persists to localStorage.
 */
export const setApiBaseUrl = (newUrl) => {
  const sanitized = sanitizeUrl(newUrl);
  if (sanitized) {
    API_BASE_URL = sanitized;
    try {
      localStorage.setItem(STORAGE_KEY, sanitized);
    } catch (_) {}
  }
  return API_BASE_URL;
};

/**
 * Checks backend health at the given URL (or active API_BASE_URL).
 * Returns { ok: boolean, status?: number, latency: number, data?: any, error?: string, isTimeout?: boolean }
 */
export const checkBackendHealth = async (targetUrl = API_BASE_URL, timeoutMs = 15000) => {
  const baseUrl = sanitizeUrl(targetUrl);
  if (!baseUrl) return { ok: false, error: "Empty base URL", latency: 0 };

  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  const start = Date.now();

  try {
    const res = await fetch(`${baseUrl}/api/health`, {
      method: "GET",
      signal: controller?.signal,
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
    const latency = Date.now() - start;
    if (res.ok) {
      let data = {};
      try { data = await res.json(); } catch (_) {}
      return { ok: true, status: res.status, latency, data };
    }
    return { ok: false, status: res.status, latency, error: `HTTP ${res.status}` };
  } catch (err) {
    const latency = Date.now() - start;
    const isTimeout = err.name === "AbortError";
    return {
      ok: false,
      latency,
      error: isTimeout ? "Connection timed out" : (err.message || "Network error"),
      isTimeout,
    };
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
};

/**
 * Non-blocking background ping to wake up spun-down Render services early.
 */
export const wakeBackend = (targetUrl = API_BASE_URL) => {
  const url = sanitizeUrl(targetUrl);
  if (!url) return;
  try {
    fetch(`${url}/api/health`, { method: "GET", mode: "cors", cache: "no-store" }).catch(() => {});
  } catch (_) {}
};

/**
 * Waits for a waking Render backend to respond 200 OK on /api/health.
 * Sends a single long-lived request (65s) because Render holds the request
 * open while booting the container, avoiding Cloudflare 429 rate-limits.
 */
export const waitForBackendReady = async (baseUrl, onProgress = () => {}, maxWaitMs = 75000) => {
  const start = Date.now();
  let attempt = 0;

  while (Date.now() - start < maxWaitMs) {
    attempt += 1;
    onProgress(
      attempt === 1
        ? "Waking up TruthLens backend server (Render Free Tier takes ~45s after idle sleep)..."
        : "Still waiting for TruthLens backend server to come online..."
    );

    const health = await checkBackendHealth(baseUrl, 65000);
    if (health.ok) {
      return true;
    }

    // Stop waiting on hard 404 or Cloudflare 429 rate limit
    if (health.status === 404 || health.status === 429) {
      return false;
    }

    // If the check failed very quickly (< 2s) without a timeout (e.g. CORS-blocked 429/502 or offline),
    // try at most once more after 8s so we don't spam Cloudflare or hang for 75s.
    if (!health.isTimeout && health.latency < 2000 && attempt >= 2) {
      return false;
    }

    // Wait 8s before a second wake attempt
    await new Promise((r) => setTimeout(r, 8000));
  }

  return false;
};

/**
 * Resilient API fetcher with automatic Render cold-start detection, health wake-up,
 * candidate fallback, and retry handling.
 *
 * @param {string} path - API endpoint path (e.g. '/api/analyze')
 * @param {RequestInit} options - Standard fetch options
 * @param {Object} [config] - Optional configuration
 * @param {Function} [config.onProgress] - Status update callback (e.g. for Render wake-up notices)
 * @param {number} [config.retries] - Number of direct retry attempts before health-wake fallback
 */
export const apiFetch = async (path, options = {}, config = {}) => {
  const { onProgress = () => {}, retries = 2 } = config;
  const candidates = getBackendCandidates();
  const active = getApiBaseUrl();

  const urlsToTry = [
    active,
    ...candidates.filter((c) => c !== active),
  ].filter(Boolean);

  let lastError = null;
  let lastBadResponse = null;

  for (let uIdx = 0; uIdx < urlsToTry.length; uIdx++) {
    const currentBase = urlsToTry[uIdx];
    const fullUrl = `${currentBase}${path.startsWith("/") ? path : `/${path}`}`;
    let wokeUpOnce = false;

    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const res = await fetch(fullUrl, options);

        // Render returns 502/503/504 while waking from sleep or if a worker restarted
        if (res.status === 502 || res.status === 503 || res.status === 504) {
          lastBadResponse = res;
          if (!wokeUpOnce) {
            wokeUpOnce = true;
            const ready = await waitForBackendReady(currentBase, onProgress, 75000);
            if (ready) {
              onProgress("Backend is online! Completing your analysis...");
              continue;
            }
          }
          if (attempt < retries) {
            await new Promise((r) => setTimeout(r, 3000));
            continue;
          }
          break;
        }

        // Valid response (2xx, or 4xx client error other than 404)
        if (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 404)) {
          if (currentBase !== getApiBaseUrl()) {
            setApiBaseUrl(currentBase);
          }
          return res;
        }

        if (res.status === 404 && uIdx < urlsToTry.length - 1) {
          lastBadResponse = res;
          break;
        }

        return res;
      } catch (netErr) {
        lastError = netErr;
        // Network error in browsers often happens when Render edge returns a 502/503 without CORS headers during spin-up
        if (!wokeUpOnce) {
          wokeUpOnce = true;
          const ready = await waitForBackendReady(currentBase, onProgress, 75000);
          if (ready) {
            onProgress("Backend is online! Completing your analysis...");
            continue;
          }
        }
        if (attempt < retries) {
          await new Promise((r) => setTimeout(r, 3000));
          continue;
        }
      }
    }
  }

  if (lastBadResponse) return lastBadResponse;
  throw lastError || new Error("Failed to reach TruthLens API backend across all candidate endpoints.");
};

export const getCaseFileDownloadUrl = (caseId) => `${getApiBaseUrl()}/reports/${caseId}/case-file/download`;
export const getSummaryDownloadUrl = (caseId) => `${getApiBaseUrl()}/reports/${caseId}/summary/download`;
export const generateCaseFile = (caseId) => apiFetch(`/api/cases/${caseId}/generate`, { method: "POST" }).then((r) => r.json());
