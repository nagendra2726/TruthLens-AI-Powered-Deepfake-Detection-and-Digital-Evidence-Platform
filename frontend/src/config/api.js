// frontend/src/config/api.js
/**
 * TruthLens Resilient API Configuration & Dynamic Backend Discovery
 * =================================================================
 * Provides robust URL resolution across local development, Render, Vercel,
 * and custom cloud deployments.
 *
 * Features:
 * - Protocol enforcement (prevents Mixed Content and relative URL misinterpretation)
 * - Auto-detection for Render deployments (e.g. truthlens-frontend-xxxx -> truthlens-api-xxxx)
 * - Runtime override via localStorage or URL query parameter (?apiUrl=...)
 * - Pre-emptive backend wake-up ping for Render Free Tier cold starts
 * - Resilient fetch helper with automatic candidate fallback and retry logic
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
 * - Prepends https:// (or http:// on localhost) if protocol is omitted
 * - Upgrades http:// to https:// on HTTPS pages (avoiding Mixed Content)
 */
export const sanitizeUrl = (rawUrl) => {
  if (!rawUrl || typeof rawUrl !== "string") return "";
  let clean = rawUrl.trim().replace(/\/+$/, "");
  if (!clean) return "";

  // If host has no dot and is not localhost (e.g. Render internal host name 'truthlens-api-vdja'), append .onrender.com
  let hostPart = clean.replace(/^https?:\/\//i, "").split("/")[0].split(":")[0];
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

  // 5. Render automatic service naming correlation
  if (typeof window !== "undefined" && window.location.hostname.includes(".onrender.com")) {
    const host = window.location.hostname; // e.g. truthlens-frontend-qbc3.onrender.com
    // Active verified backend service URL
    add("https://truthlens-api-vdja.onrender.com");

    // Try replacing "frontend" with "api" (keeps same random hash)
    if (host.includes("frontend")) {
      add(`https://${host.replace("frontend", "api")}`);
      add(`https://${host.replace("frontend", "backend")}`);
    }
    // Generic TruthLens Render service names
    add("https://truthlens-api.onrender.com");
    add("https://truthlens-backend.onrender.com");
  }

  // 6. Localhost development default
  if (isLocalhost) {
    const localHost = (typeof window !== "undefined" && window.location.hostname) || "localhost";
    add(`http://${localHost}:8000`);
    add("http://localhost:8000");
    add("http://127.0.0.1:8000");
  }

  // 7. Fallback standard cloud URL
  add("https://truthlens-api.onrender.com");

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
 * Returns { ok: boolean, status: number, latency: number, data?: any, error?: string }
 */
export const checkBackendHealth = async (targetUrl = API_BASE_URL, timeoutMs = 8000) => {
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
 * Resilient API fetcher with automatic Render cold-start detection, candidate fallback,
 * and retry handling.
 *
 * @param {string} path - API endpoint path (e.g. '/api/analyze')
 * @param {RequestInit} options - Standard fetch options
 * @param {Object} [config] - Optional configuration
 * @param {Function} [config.onProgress] - Status update callback (e.g. for Render wake-up notices)
 * @param {number} [config.retries] - Number of retry attempts on 502/503/timeout
 */
export const apiFetch = async (path, options = {}, config = {}) => {
  const { onProgress = () => {}, retries = 2 } = config;
  const candidates = getBackendCandidates();

  let lastError = null;

  // Try active URL first, then other candidates if active URL fails completely
  const urlsToTry = [
    API_BASE_URL,
    ...candidates.filter(c => c !== API_BASE_URL),
  ];

  for (let uIdx = 0; uIdx < urlsToTry.length; uIdx++) {
    const currentBase = urlsToTry[uIdx];
    const fullUrl = `${currentBase}${path.startsWith('/') ? path : `/${path}`}`;

    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        if (attempt > 0) {
          onProgress(`Backend is waking up (Render spin-up attempt ${attempt}/${retries})...`);
          // Wait 3s before retry
          await new Promise(r => setTimeout(r, 3000));
        }

        const res = await fetch(fullUrl, options);

        // If Render edge returns 502/503/504 while waking up, retry this URL
        if ((res.status === 502 || res.status === 503 || res.status === 504) && attempt < retries) {
          continue;
        }

        // If successful or client error (not 404/502/503), save working URL and return
        if (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 404)) {
          if (currentBase !== API_BASE_URL) {
            setApiBaseUrl(currentBase);
          }
          return res;
        }

        // If 404, might be an alternate endpoint or wrong backend candidate
        if (res.status === 404 && uIdx < urlsToTry.length - 1) {
          break; // Try next candidate URL
        }

        return res;
      } catch (netErr) {
        lastError = netErr;
        // On network error (Render waking up or connection refused), retry or try next candidate
        if (attempt < retries) {
          continue;
        }
      }
    }
  }

  throw lastError || new Error("Failed to reach TruthLens API backend across all candidate endpoints.");
};

export const getCaseFileDownloadUrl = (caseId) => `${getApiBaseUrl()}/reports/${caseId}/case-file/download`;
export const getSummaryDownloadUrl = (caseId) => `${getApiBaseUrl()}/reports/${caseId}/summary/download`;
export const generateCaseFile = (caseId) => apiFetch(`/api/cases/${caseId}/generate`, { method: "POST" }).then(r => r.json());
