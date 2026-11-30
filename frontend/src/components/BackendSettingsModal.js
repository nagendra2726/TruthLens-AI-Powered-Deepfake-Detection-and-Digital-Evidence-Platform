import React, { useState, useEffect } from 'react';
import { X, Server, CheckCircle2, AlertCircle, RefreshCw, ExternalLink } from 'lucide-react';
import {
  getApiBaseUrl,
  setApiBaseUrl,
  getBackendCandidates,
  checkBackendHealth,
  sanitizeUrl
} from '../config/api';

export const BackendSettingsModal = ({ isOpen, onClose, onUrlChanged }) => {
  const [urlInput, setUrlInput] = useState('');
  const [candidates, setCandidates] = useState([]);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [statusMessage, setStatusMessage] = useState('');

  useEffect(() => {
    if (isOpen) {
      const current = getApiBaseUrl();
      setUrlInput(current);
      setCandidates(getBackendCandidates());
      setTestResult(null);
      setStatusMessage('');
      runTest(current);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const runTest = async (testUrl) => {
    const clean = sanitizeUrl(testUrl);
    if (!clean) {
      setTestResult({ ok: false, error: 'Please enter a valid URL' });
      return;
    }
    setTesting(true);
    setTestResult(null);
    setStatusMessage(`Pinging ${clean}/api/health...`);

    const result = await checkBackendHealth(clean, 10000);
    setTesting(false);
    setTestResult(result);
    if (result.ok) {
      setStatusMessage(`Connected! Latency: ${result.latency}ms`);
    } else {
      setStatusMessage(
        result.isTimeout
          ? 'Backend timed out. If running on Render Free Tier, it may take ~45-60s to spin up.'
          : `Connection failed: ${result.error}`
      );
    }
  };

  const handleSave = () => {
    const clean = sanitizeUrl(urlInput);
    if (!clean) return;
    setApiBaseUrl(clean);
    onUrlChanged?.(clean);
    onClose();
  };

  const handleSelectCandidate = (candidateUrl) => {
    setUrlInput(candidateUrl);
    runTest(candidateUrl);
  };

  return (
    <div
      style={{
        position: 'fixed',
        top: 0, left: 0, right: 0, bottom: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.65)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 9999,
        padding: '1rem',
      }}
      onClick={onClose}
    >
      <div
        style={{
          background: '#ffffff',
          borderRadius: '16px',
          maxWidth: '560px',
          width: '100%',
          boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)',
          border: '1px solid #e2e8f0',
          overflow: 'hidden',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div style={{
          padding: '1.25rem 1.5rem',
          borderBottom: '1px solid #f1f5f9',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <div style={{
              width: 36, height: 36,
              borderRadius: '8px',
              background: '#eff6ff',
              color: '#2563eb',
              display: 'flex', alignItems: 'center', justifyContent: 'center'
            }}>
              <Server size={18} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700, color: '#0f172a' }}>
                Backend API Connection
              </h3>
              <p style={{ margin: 0, fontSize: '0.8rem', color: '#64748b' }}>
                Verify and configure the TruthLens backend server URL
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            style={{
              background: 'none', border: 'none', cursor: 'pointer',
              color: '#94a3b8', padding: '0.4rem', borderRadius: '6px',
              display: 'flex', alignItems: 'center', justifyContent: 'center'
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Content */}
        <div style={{ padding: '1.5rem' }}>
          {/* Active URL Input */}
          <div style={{ marginBottom: '1.25rem' }}>
            <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: '#334155', marginBottom: '0.4rem' }}>
              Backend URL (FastAPI Server)
            </label>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <input
                type="text"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://truthlens-api-xxxx.onrender.com"
                style={{
                  flex: 1,
                  padding: '0.6rem 0.85rem',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  fontSize: '0.875rem',
                  fontFamily: 'monospace',
                  outline: 'none',
                }}
              />
              <button
                type="button"
                onClick={() => runTest(urlInput)}
                disabled={testing}
                style={{
                  padding: '0.6rem 1rem',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  background: '#f8fafc',
                  color: '#334155',
                  fontSize: '0.85rem',
                  fontWeight: 600,
                  cursor: testing ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                }}
              >
                <RefreshCw size={14} className={testing ? 'animate-spin' : ''} />
                {testing ? 'Testing...' : 'Test'}
              </button>
            </div>
          </div>

          {/* Test Status Banner */}
          {statusMessage && (
            <div style={{
              padding: '0.75rem 1rem',
              borderRadius: '8px',
              marginBottom: '1.25rem',
              fontSize: '0.825rem',
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              background: testResult?.ok ? '#f0fdf4' : testResult?.ok === false ? '#fef2f2' : '#f8fafc',
              border: `1px solid ${testResult?.ok ? '#bbf7d0' : testResult?.ok === false ? '#fecaca' : '#e2e8f0'}`,
              color: testResult?.ok ? '#166534' : testResult?.ok === false ? '#991b1b' : '#475569',
            }}>
              {testResult?.ok ? (
                <CheckCircle2 size={16} color="#16a34a" style={{ flexShrink: 0 }} />
              ) : testResult?.ok === false ? (
                <AlertCircle size={16} color="#dc2626" style={{ flexShrink: 0 }} />
              ) : (
                <RefreshCw size={14} color="#64748b" className="animate-spin" style={{ flexShrink: 0 }} />
              )}
              <span>{statusMessage}</span>
            </div>
          )}

          {/* Detected Candidate URLs */}
          {candidates.length > 0 && (
            <div style={{ marginBottom: '1.25rem' }}>
              <span style={{ fontSize: '0.78rem', fontWeight: 600, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                Detected Candidate URLs
              </span>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', marginTop: '0.4rem' }}>
                {candidates.map((cand) => (
                  <div
                    key={cand}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '0.5rem 0.75rem',
                      borderRadius: '6px',
                      background: cand === sanitizeUrl(urlInput) ? '#eff6ff' : '#f8fafc',
                      border: `1px solid ${cand === sanitizeUrl(urlInput) ? '#bfdbfe' : '#e2e8f0'}`,
                      fontSize: '0.8rem',
                      fontFamily: 'monospace',
                    }}
                  >
                    <span style={{ color: cand === sanitizeUrl(urlInput) ? '#1d4ed8' : '#334155', wordBreak: 'break-all' }}>
                      {cand}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleSelectCandidate(cand)}
                      style={{
                        padding: '0.25rem 0.6rem',
                        fontSize: '0.75rem',
                        fontWeight: 600,
                        borderRadius: '4px',
                        border: 'none',
                        cursor: 'pointer',
                        background: cand === sanitizeUrl(urlInput) ? '#2563eb' : '#e2e8f0',
                        color: cand === sanitizeUrl(urlInput) ? '#ffffff' : '#334155',
                      }}
                    >
                      {cand === sanitizeUrl(urlInput) ? 'Selected' : 'Use'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Helpful Render Free Tier tip */}
          <div style={{
            padding: '0.65rem 0.85rem',
            borderRadius: '6px',
            background: '#fffbeb',
            border: '1px solid #fef3c7',
            fontSize: '0.775rem',
            color: '#92400e',
            lineHeight: 1.4,
          }}>
            <strong>Render Free Tier Note:</strong> Inactive web services sleep after 15 minutes.
            The first request wakes up the service and can take 45–60 seconds. Once connected, responses are instantaneous.
          </div>
        </div>

        {/* Footer */}
        <div style={{
          padding: '1rem 1.5rem',
          borderTop: '1px solid #f1f5f9',
          background: '#f8fafc',
          display: 'flex',
          justifyContent: 'flex-end',
          gap: '0.75rem',
        }}>
          <button
            type="button"
            onClick={onClose}
            style={{
              padding: '0.55rem 1.1rem',
              borderRadius: '8px',
              border: '1px solid #cbd5e1',
              background: '#ffffff',
              color: '#334155',
              fontSize: '0.85rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            style={{
              padding: '0.55rem 1.25rem',
              borderRadius: '8px',
              border: 'none',
              background: '#2563eb',
              color: '#ffffff',
              fontSize: '0.85rem',
              fontWeight: 600,
              cursor: 'pointer',
              boxShadow: '0 1px 2px 0 rgba(0, 0, 0, 0.05)',
            }}
          >
            Save & Connect
          </button>
        </div>
      </div>
    </div>
  );
};
