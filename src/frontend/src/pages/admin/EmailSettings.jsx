import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../services/api.js'
import { useAuth } from '../../stores/store.js'

export function EmailSettings() {
  const user = useAuth((s) => s.user)
  const [smtp, setSmtp] = useState({
    enabled: false,
    host: 'smtp.gmail.com',
    port: 587,
    encryption: 'tls',
    username: '',
    password: '',
    from_email: 'orders@buttonwalay.test',
    from_name: 'Buttonwalay Store',
    has_password: false,
  })

  const [testEmail, setTestEmail] = useState(user?.email || 'admin@appstore.test')
  const [testBusy, setTestBusy] = useState(false)
  const [testResult, setTestResult] = useState(null)

  const [saving, setSaving] = useState(false)
  const [draining, setDraining] = useState(false)
  const [retryingId, setRetryingId] = useState(null)

  const [messages, setMessages] = useState([])
  const [statusFilter, setStatusFilter] = useState('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [activeMessage, setActiveMessage] = useState(null)
  const [msgTab, setMsgTab] = useState('html') // 'html' or 'text'

  const [notice, setNotice] = useState(null)
  const [error, setError] = useState(null)

  const flash = (msg) => {
    setNotice(msg)
    setError(null)
    setTimeout(() => setNotice(null), 4000)
  }

  // Load SMTP config & outbox
  const loadConfig = useCallback(() => {
    api.get('/outbox?settings=1')
      .then(({ data }) => {
        if (data.smtp) {
          setSmtp((prev) => ({ ...prev, ...data.smtp }))
        }
      })
      .catch((e) => setError(e.message))
  }, [])

  const loadMessages = useCallback(() => {
    const params = new URLSearchParams()
    if (statusFilter !== 'all') params.set('status', statusFilter)
    if (searchQuery.trim()) params.set('q', searchQuery.trim())

    api.get(`/outbox?${params.toString()}`)
      .then(({ data }) => setMessages(data.messages || []))
      .catch((e) => setError(e.message))
  }, [statusFilter, searchQuery])

  useEffect(() => {
    loadConfig()
    loadMessages()
  }, [loadConfig, loadMessages])

  const handleSmtpSave = async (e) => {
    e.preventDefault()
    setSaving(true)
    setError(null)
    try {
      const payload = { ...smtp }
      // If user didn't change the masked password, don't overwrite with dots
      if (payload.password === '••••••••') {
        delete payload.password
      }
      await api.post('/outbox?settings=1', payload)
      flash('SMTP settings saved successfully!')
      loadConfig()
    } catch (err) {
      setError(err.message || 'Failed to save SMTP configuration.')
    } finally {
      setSaving(false)
    }
  }

  const handleSendTest = async (e) => {
    e.preventDefault()
    if (!testEmail) return
    setTestBusy(true)
    setTestResult(null)
    setError(null)
    try {
      const { data } = await api.post('/outbox?action=test', {
        test_email: testEmail,
        smtp: smtp.password === '••••••••' ? { ...smtp, password: '' } : smtp,
      })
      setTestResult({ ok: true, message: data.message || 'Test email sent successfully!' })
      loadMessages()
    } catch (err) {
      setTestResult({ ok: false, message: err.message || 'SMTP connection failed.' })
    } finally {
      setTestBusy(false)
    }
  }

  const handleDrainQueue = async () => {
    setDraining(true)
    setError(null)
    try {
      const { data } = await api.post('/outbox?action=drain')
      flash(data.message || 'Queue dispatched successfully.')
      loadMessages()
    } catch (err) {
      setError(err.message || 'Failed to dispatch queue.')
    } finally {
      setDraining(false)
    }
  }

  const handleRetryMessage = async (id) => {
    setRetryingId(id)
    setError(null)
    try {
      const { data } = await api.post('/outbox?action=retry', { id })
      flash(data.message || `Message #${id} sent successfully!`)
      loadMessages()
      if (activeMessage?.id === id) {
        inspectMessage(id)
      }
    } catch (err) {
      setError(err.message || `Failed to retry message #${id}`)
    } finally {
      setRetryingId(null)
    }
  }

  const inspectMessage = async (id) => {
    try {
      const { data } = await api.get(`/outbox?id=${id}`)
      setActiveMessage(data.message)
      setMsgTab(data.message.body_html ? 'html' : 'text')
    } catch (err) {
      setError(err.message)
    }
  }

  const applyPreset = (preset) => {
    if (preset === 'gmail') {
      setSmtp((s) => ({
        ...s,
        host: 'smtp.gmail.com',
        port: 587,
        encryption: 'tls',
      }))
    } else if (preset === 'brevo') {
      setSmtp((s) => ({
        ...s,
        host: 'smtp-relay.brevo.com',
        port: 587,
        encryption: 'tls',
      }))
    } else if (preset === 'ses') {
      setSmtp((s) => ({
        ...s,
        host: 'email-smtp.us-east-1.amazonaws.com',
        port: 587,
        encryption: 'tls',
      }))
    }
  }

  const queuedCount = messages.filter((m) => m.status === 'queued').length
  const sentCount = messages.filter((m) => m.status === 'sent').length
  const failedCount = messages.filter((m) => m.status === 'failed').length

  return (
    <div className="admin-console-page">
      <main className="admin-main-container">
        {notice && <div className="flash flash-success mb-md">{notice}</div>}
        {error && <div className="flash flash-error mb-md">{error}</div>}

        <div className="admin-page-header">
          <div>
            <div className="admin-breadcrumb">
              <Link to="/admin">Admin</Link> / <span>Settings</span> / <span>Email &amp; SMTP</span>
            </div>
            <h1 className="admin-page-title">Transactional Email &amp; SMTP Console</h1>
            <p className="admin-page-subtitle">
              Configure SMTP transport for order confirmations and invoice dispatch. All emails are durably recorded in the Outbox with live delivery inspection and manual queue controls.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              className="btn btn--primary"
              disabled={draining}
              onClick={handleDrainQueue}
              style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              {draining ? 'Dispatching...' : '⚡ Dispatch Queue Now'}
            </button>
          </div>
        </div>

        {/* TOP SUMMARY STATS */}
        <div className="grid grid--3" style={{ gap: 'var(--space-md)', marginBottom: 'var(--space-lg)' }}>
          <div className="card" style={{ padding: 'var(--space-md)', borderLeft: '4px solid #f6ad55' }}>
            <span className="eyebrow">Pending In Queue</span>
            <div style={{ fontSize: '24px', fontWeight: 700, marginTop: '4px' }}>{queuedCount}</div>
            <span className="muted t-body-xs">Awaiting automatic or manual dispatch</span>
          </div>
          <div className="card" style={{ padding: 'var(--space-md)', borderLeft: '4px solid var(--moss, #2e7d32)' }}>
            <span className="eyebrow">Successfully Sent</span>
            <div style={{ fontSize: '24px', fontWeight: 700, marginTop: '4px', color: 'var(--moss, #2e7d32)' }}>{sentCount}</div>
            <span className="muted t-body-xs">Delivered to customer inboxes</span>
          </div>
          <div className="card" style={{ padding: 'var(--space-md)', borderLeft: '4px solid #e53e3e' }}>
            <span className="eyebrow">Delivery Failures</span>
            <div style={{ fontSize: '24px', fontWeight: 700, marginTop: '4px', color: '#e53e3e' }}>{failedCount}</div>
            <span className="muted t-body-xs">Can be inspected and retried</span>
          </div>
        </div>

        <div className="grid grid--2" style={{ gap: 'var(--space-lg)', alignItems: 'start', marginBottom: 'var(--space-xl)' }}>
          
          {/* ================= SECTION 1: SMTP CONFIGURATION ================= */}
          <div className="card admin-form-card" style={{ borderTop: smtp.enabled ? '4px solid var(--moss, #2e7d32)' : '4px solid #bbb' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-md)' }}>
              <div>
                <h2 style={{ fontSize: 'var(--title-md)', margin: 0 }}>SMTP Server Configuration</h2>
                <span className="muted t-body-xs">Connect external mail provider (Gmail, Brevo, SES, etc.)</span>
              </div>
              <label className="toggle-label" style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontWeight: 600 }}>
                <input
                  type="checkbox"
                  checked={!!smtp.enabled}
                  onChange={(e) => setSmtp({ ...smtp, enabled: e.target.checked })}
                  style={{ width: '18px', height: '18px', accentColor: 'var(--moss, #2e7d32)' }}
                />
                <span>{smtp.enabled ? 'Enabled' : 'Disabled'}</span>
              </label>
            </div>

            <div style={{ display: 'flex', gap: '6px', marginBottom: 'var(--space-md)', flexWrap: 'wrap' }}>
              <span className="muted t-body-xs" style={{ alignSelf: 'center', marginRight: '4px' }}>Quick Presets:</span>
              <button type="button" className="btn btn--outline btn--sm" style={{ padding: '3px 8px', fontSize: '0.75em' }} onClick={() => applyPreset('gmail')}>Gmail</button>
              <button type="button" className="btn btn--outline btn--sm" style={{ padding: '3px 8px', fontSize: '0.75em' }} onClick={() => applyPreset('brevo')}>Brevo (Sendinblue)</button>
              <button type="button" className="btn btn--outline btn--sm" style={{ padding: '3px 8px', fontSize: '0.75em' }} onClick={() => applyPreset('ses')}>AWS SES</button>
            </div>

            <form onSubmit={handleSmtpSave}>
              <div className="grid grid--2" style={{ gap: 'var(--space-sm)' }}>
                <div className="field-group mb-sm">
                  <label className="field-label">SMTP Host / Server</label>
                  <input
                    type="text"
                    className="input"
                    value={smtp.host || ''}
                    onChange={(e) => setSmtp({ ...smtp, host: e.target.value })}
                    placeholder="e.g. smtp.gmail.com"
                    required
                  />
                </div>
                <div className="field-group mb-sm">
                  <label className="field-label">Port</label>
                  <input
                    type="number"
                    className="input"
                    value={smtp.port || 587}
                    onChange={(e) => setSmtp({ ...smtp, port: Number(e.target.value) })}
                    required
                  />
                </div>
              </div>

              <div className="grid grid--2" style={{ gap: 'var(--space-sm)' }}>
                <div className="field-group mb-sm">
                  <label className="field-label">Encryption Protocol</label>
                  <select
                    className="input"
                    value={smtp.encryption || 'tls'}
                    onChange={(e) => setSmtp({ ...smtp, encryption: e.target.value })}
                  >
                    <option value="tls">STARTTLS (Port 587 / Recommended)</option>
                    <option value="ssl">SSL / SMTPS (Port 465)</option>
                    <option value="none">None / Unencrypted (Port 25)</option>
                  </select>
                </div>
                <div className="field-group mb-sm">
                  <label className="field-label">SMTP Username</label>
                  <input
                    type="text"
                    className="input"
                    value={smtp.username || ''}
                    onChange={(e) => setSmtp({ ...smtp, username: e.target.value })}
                    placeholder="e.g. orders@buttonwalay.com or API Key"
                  />
                </div>
              </div>

              <div className="field-group mb-sm">
                <label className="field-label">
                  SMTP Password / App Secret {smtp.has_password && <span className="muted t-body-xs">(Key is saved)</span>}
                </label>
                <input
                  type="password"
                  className="input"
                  value={smtp.password || ''}
                  onChange={(e) => setSmtp({ ...smtp, password: e.target.value })}
                  placeholder={smtp.has_password ? '•••••••• (leave unchanged to keep current key)' : 'Enter SMTP password or API secret'}
                />
              </div>

              <div className="grid grid--2" style={{ gap: 'var(--space-sm)' }}>
                <div className="field-group mb-sm">
                  <label className="field-label">From / Sender Email</label>
                  <input
                    type="email"
                    className="input"
                    value={smtp.from_email || ''}
                    onChange={(e) => setSmtp({ ...smtp, from_email: e.target.value })}
                    placeholder="orders@buttonwalay.com"
                    required
                  />
                </div>
                <div className="field-group mb-sm">
                  <label className="field-label">From / Sender Name</label>
                  <input
                    type="text"
                    className="input"
                    value={smtp.from_name || ''}
                    onChange={(e) => setSmtp({ ...smtp, from_name: e.target.value })}
                    placeholder="Buttonwalay Store"
                    required
                  />
                </div>
              </div>

              <div style={{ marginTop: 'var(--space-md)', textAlign: 'right' }}>
                <button type="submit" className="btn btn--primary" disabled={saving}>
                  {saving ? 'Saving...' : 'Save SMTP Settings'}
                </button>
              </div>
            </form>
          </div>

          {/* ================= SECTION 2: LIVE TEST EMAIL TOOL ================= */}
          <div className="card admin-form-card" style={{ borderTop: '4px solid var(--ochre, #b26a00)' }}>
            <h2 style={{ fontSize: 'var(--title-md)', margin: '0 0 var(--space-xs)' }}>Live SMTP Connection Test</h2>
            <p className="muted t-body-xs" style={{ marginBottom: 'var(--space-md)' }}>
              Send an instant test email to verify DNS resolution, socket connectivity, TLS handshake, and authentication.
            </p>

            <form onSubmit={handleSendTest}>
              <div className="field-group mb-sm">
                <label className="field-label">Test Recipient Email Address</label>
                <input
                  type="email"
                  className="input"
                  value={testEmail}
                  onChange={(e) => setTestEmail(e.target.value)}
                  placeholder="e.g. your-email@gmail.com"
                  required
                />
              </div>

              <div style={{ marginTop: 'var(--space-md)' }}>
                <button
                  type="submit"
                  className="btn btn--outline"
                  disabled={testBusy || !testEmail}
                  style={{ width: '100%', padding: '10px' }}
                >
                  {testBusy ? 'Connecting to SMTP server & sending...' : '✉ Send Test Email'}
                </button>
              </div>

              {testResult && (
                <div
                  style={{
                    marginTop: 'var(--space-md)',
                    padding: '12px',
                    borderRadius: '6px',
                    background: testResult.ok ? '#f0fff4' : '#fff5f5',
                    border: testResult.ok ? '1px solid #c6f6d5' : '1px solid #fed7d7',
                    color: testResult.ok ? '#22543d' : '#9b2c2c',
                    fontSize: '0.9em',
                    lineHeight: 1.5,
                  }}
                >
                  <strong>{testResult.ok ? '✓ Connection Verified' : '✕ Test Failed'}:</strong>
                  <div style={{ marginTop: '4px', wordBreak: 'break-word', fontFamily: testResult.ok ? 'inherit' : 'monospace', fontSize: '0.85em' }}>
                    {testResult.message}
                  </div>
                </div>
              )}
            </form>
          </div>

        </div>

        {/* ================= SECTION 3: OUTBOX MESSAGES LEDGER ================= */}
        <div className="card admin-table-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-md)', flexWrap: 'wrap', gap: '8px' }}>
            <div>
              <h2 style={{ fontSize: 'var(--title-md)', margin: 0 }}>Outbox Queue &amp; History</h2>
              <span className="muted t-body-xs">Every transactional email created by checkout, RMA, or admin status changes</span>
            </div>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <input
                type="text"
                className="input"
                placeholder="Search recipient or subject..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{ width: '220px', fontSize: '0.85em' }}
              />
              <select
                className="input"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                style={{ width: '130px', fontSize: '0.85em' }}
              >
                <option value="all">All States</option>
                <option value="queued">Queued</option>
                <option value="sending">Sending</option>
                <option value="sent">Sent</option>
                <option value="failed">Failed</option>
              </select>
            </div>
          </div>

          <table className="data-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Recipient</th>
                <th>Subject</th>
                <th>Template</th>
                <th>Status</th>
                <th>Attempts</th>
                <th>Queued At</th>
                <th>Sent At</th>
                <th className="right">Action</th>
              </tr>
            </thead>
            <tbody>
              {messages.map((m) => (
                <tr key={m.id}>
                  <td className="tabular">#{m.id}</td>
                  <td className="muted">
                    <strong>{m.to_name || ''}</strong>
                    <div style={{ fontSize: '0.85em' }}>{m.to_email}</div>
                  </td>
                  <td>
                    <span style={{ fontWeight: 600 }}>{m.subject}</span>
                    {m.last_error && (
                      <div style={{ color: '#e53e3e', fontSize: '0.75em', marginTop: '2px', maxWidth: '300px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={m.last_error}>
                        Error: {m.last_error}
                      </div>
                    )}
                  </td>
                  <td><code>{m.template}</code></td>
                  <td>
                    <span className={`tag ${m.status === 'sent' ? 'tag--ok' : m.status === 'failed' ? 'tag--error' : m.status === 'sending' ? 'tag--warning' : ''}`}>
                      {m.status.toUpperCase()}
                    </span>
                  </td>
                  <td className="tabular">{m.attempts}</td>
                  <td className="tabular muted">{m.queued_at ? new Date(m.queued_at).toLocaleString() : '—'}</td>
                  <td className="tabular muted">{m.sent_at ? new Date(m.sent_at).toLocaleString() : '—'}</td>
                  <td className="right" style={{ whiteSpace: 'nowrap' }}>
                    {m.status === 'failed' && (
                      <button
                        type="button"
                        className="btn btn--outline btn--sm"
                        style={{ marginRight: '6px', padding: '3px 8px', fontSize: '0.75em' }}
                        disabled={retryingId === m.id}
                        onClick={() => handleRetryMessage(m.id)}
                      >
                        {retryingId === m.id ? 'Retrying...' : 'Retry'}
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn--outline btn--sm"
                      style={{ padding: '3px 8px', fontSize: '0.75em' }}
                      onClick={() => inspectMessage(m.id)}
                    >
                      Inspect
                    </button>
                  </td>
                </tr>
              ))}
              {messages.length === 0 && (
                <tr>
                  <td colSpan={9} className="muted" style={{ textAlign: 'center', padding: '24px' }}>
                    No outbox messages found matching criteria.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* ================= MODAL: MESSAGE INSPECTOR ================= */}
        {activeMessage && (
          <div className="modal-overlay" onClick={() => setActiveMessage(null)}>
            <div className="modal-container" style={{ maxWidth: '720px' }} onClick={(e) => e.stopPropagation()}>
              <div className="modal-header-bar">
                <div>
                  <h2 style={{ margin: 0, fontSize: 'var(--title-md)' }}>Message #{activeMessage.id} Inspection</h2>
                  <span className="muted t-body-xs">{activeMessage.subject}</span>
                </div>
                <button className="modal-close-button" onClick={() => setActiveMessage(null)}>✕</button>
              </div>

              <div className="modal-body-scroll">
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '8px', background: '#f8f9fa', padding: '12px', borderRadius: '6px', fontSize: '0.85em', marginBottom: '14px' }}>
                  <div><strong>To:</strong> {activeMessage.to_name ? `${activeMessage.to_name} <${activeMessage.to_email}>` : activeMessage.to_email}</div>
                  <div><strong>Status:</strong> <span className={`tag ${activeMessage.status === 'sent' ? 'tag--ok' : activeMessage.status === 'failed' ? 'tag--error' : ''}`}>{activeMessage.status}</span></div>
                  <div><strong>Template:</strong> <code>{activeMessage.template}</code></div>
                  <div><strong>Queued:</strong> {activeMessage.queued_at}</div>
                  {activeMessage.sent_at && <div><strong>Sent:</strong> {activeMessage.sent_at}</div>}
                  {activeMessage.last_error && <div style={{ gridColumn: '1 / -1', color: '#e53e3e' }}><strong>Error:</strong> {activeMessage.last_error}</div>}
                </div>

                <div style={{ display: 'flex', gap: '8px', borderBottom: '1px solid #e2e8f0', marginBottom: '12px' }}>
                  <button
                    type="button"
                    className={`btn btn--sm ${msgTab === 'html' ? 'btn--primary' : 'btn--outline'}`}
                    style={{ borderRadius: '4px 4px 0 0', padding: '6px 12px' }}
                    onClick={() => setMsgTab('html')}
                    disabled={!activeMessage.body_html}
                  >
                    Rendered HTML Preview
                  </button>
                  <button
                    type="button"
                    className={`btn btn--sm ${msgTab === 'text' ? 'btn--primary' : 'btn--outline'}`}
                    style={{ borderRadius: '4px 4px 0 0', padding: '6px 12px' }}
                    onClick={() => setMsgTab('text')}
                  >
                    Raw Plaintext
                  </button>
                </div>

                {msgTab === 'html' && activeMessage.body_html ? (
                  <div style={{ border: '1px solid #e2e8f0', borderRadius: '6px', padding: '12px', background: '#f7fafc', minHeight: '300px' }}>
                    <div dangerouslySetInnerHTML={{ __html: activeMessage.body_html }} />
                  </div>
                ) : (
                  <pre style={{ background: '#2d3748', color: '#f7fafc', padding: '16px', borderRadius: '6px', fontSize: '13px', whiteSpace: 'pre-wrap', maxHeight: '400px', overflowY: 'auto' }}>
                    {activeMessage.body_text || activeMessage.body || '(No plaintext content)'}
                  </pre>
                )}
              </div>

              <div className="modal-footer-bar" style={{ display: 'flex', justifyContent: 'space-between' }}>
                <div>
                  {activeMessage.status === 'failed' && (
                    <button
                      type="button"
                      className="btn btn--primary"
                      disabled={retryingId === activeMessage.id}
                      onClick={() => handleRetryMessage(activeMessage.id)}
                    >
                      {retryingId === activeMessage.id ? 'Retrying...' : 'Retry Sending Now'}
                    </button>
                  )}
                </div>
                <button type="button" className="btn btn-secondary-action" onClick={() => setActiveMessage(null)}>
                  Close
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  )
}
