import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../services/api.js'

export function Payments() {
  const [methods, setMethods] = useState({
    cod: {
      enabled: true,
      name: 'Cash on Delivery (COD)',
      description: 'Pay cash to the courier rider upon delivery at your doorstep.',
      instructions: 'Please have the exact cash amount ready for the delivery rider.',
      fee: '0.00',
      min_order: '',
      max_order: '',
    },
    bank_transfer: {
      enabled: true,
      name: 'Direct Bank Transfer (IBFT)',
      description: 'Transfer directly using online banking or mobile app (Meezan, HBL, Nayapay, Sadapay, etc.).',
      bank_name: 'Meezan Bank Limited',
      account_title: 'Buttonwalay Pvt Ltd',
      account_number: '01020304050607',
      iban: 'PK00MEZN0000000102030405',
      branch_code: '0102',
      instructions: 'Please transfer the order total to our bank account. Use your Order ID as the transfer reference/remarks. You can also share the payment screenshot to our WhatsApp.',
      whatsapp_number: '03001234567',
    },
  })

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState(null)

  const flash = (msg) => {
    setNotice(msg)
    setError(null)
    setTimeout(() => setNotice(null), 4000)
  }

  const load = useCallback(() => {
    setLoading(true)
    api.get('/payments')
      .then(({ data }) => {
        if (data.methods) {
          setMethods((prev) => ({
            cod: { ...prev.cod, ...(data.methods.cod || {}) },
            bank_transfer: { ...prev.bank_transfer, ...(data.methods.bank_transfer || {}) },
          }))
        }
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const handleCodChange = (key, val) => {
    setMethods((prev) => ({
      ...prev,
      cod: { ...prev.cod, [key]: val },
    }))
  }

  const handleBankChange = (key, val) => {
    setMethods((prev) => ({
      ...prev,
      bank_transfer: { ...prev.bank_transfer, [key]: val },
    }))
  }

  const handleSave = async (e) => {
    e.preventDefault()
    setSaving(true)
    setError(null)
    try {
      await api.post('/payments', { methods })
      flash('Payment methods saved successfully!')
    } catch (err) {
      setError(err.message || 'Failed to save payment settings.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="admin-console-page">
      <main className="admin-main-container">
        {notice && <div className="flash flash-success mb-md">{notice}</div>}
        {error && <div className="flash flash-error mb-md">{error}</div>}

        <div className="admin-page-header">
          <div>
            <div className="admin-breadcrumb">
              <Link to="/admin">Admin</Link> / <span>Settings</span> / <span>Payments</span>
            </div>
            <h1 className="admin-page-title">Payment Methods &amp; Gateways</h1>
            <p className="admin-page-subtitle">
              Configure offline payments for Pakistan: Cash on Delivery (COD) and Direct Bank Transfer (IBFT). No external API keys or payment gateway accounts required.
            </p>
          </div>
        </div>

        {loading ? (
          <div className="card loading-placeholder p-xl text-center">Loading payment settings...</div>
        ) : (
          <form onSubmit={handleSave}>
            <div className="grid grid--2" style={{ gap: 'var(--space-lg)', alignItems: 'start' }}>
              
              {/* ================= SECTION 1: CASH ON DELIVERY ================= */}
              <div className="card admin-form-card" style={{ borderTop: methods.cod.enabled ? '4px solid var(--moss, #2e7d32)' : '4px solid #bbb' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-md)' }}>
                  <div>
                    <h2 style={{ fontSize: 'var(--title-md)', margin: 0 }}>Cash on Delivery (COD)</h2>
                    <span className="muted t-body-xs">Pay upon courier delivery</span>
                  </div>
                  <label className="toggle-label" style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontWeight: 600 }}>
                    <input
                      type="checkbox"
                      checked={!!methods.cod.enabled}
                      onChange={(e) => handleCodChange('enabled', e.target.checked)}
                      style={{ width: '18px', height: '18px', accentColor: 'var(--moss, #2e7d32)' }}
                    />
                    <span>{methods.cod.enabled ? 'Enabled' : 'Disabled'}</span>
                  </label>
                </div>

                <div className="field-group mb-sm">
                  <label className="field-label">Display Title in Checkout</label>
                  <input
                    type="text"
                    className="input"
                    value={methods.cod.name || ''}
                    onChange={(e) => handleCodChange('name', e.target.value)}
                    required
                  />
                </div>

                <div className="field-group mb-sm">
                  <label className="field-label">Customer Description</label>
                  <input
                    type="text"
                    className="input"
                    value={methods.cod.description || ''}
                    onChange={(e) => handleCodChange('description', e.target.value)}
                    placeholder="Short description shown under payment option in checkout"
                  />
                </div>

                <div className="field-group mb-sm">
                  <label className="field-label">Delivery Instructions for Customer</label>
                  <textarea
                    className="input"
                    rows="3"
                    value={methods.cod.instructions || ''}
                    onChange={(e) => handleCodChange('instructions', e.target.value)}
                    placeholder="Instructions printed on order confirmation or invoice"
                  />
                </div>

                <div className="grid grid--2" style={{ gap: 'var(--space-sm)' }}>
                  <div className="field-group">
                    <label className="field-label">COD Extra Handling Fee (PKR)</label>
                    <input
                      type="number"
                      step="1"
                      className="input"
                      value={methods.cod.fee || '0'}
                      onChange={(e) => handleCodChange('fee', e.target.value)}
                      placeholder="0.00"
                    />
                  </div>
                  <div className="field-group">
                    <label className="field-label">Max Order Limit for COD (PKR)</label>
                    <input
                      type="number"
                      className="input"
                      value={methods.cod.max_order || ''}
                      onChange={(e) => handleCodChange('max_order', e.target.value)}
                      placeholder="e.g. 50000 (optional)"
                    />
                  </div>
                </div>
              </div>

              {/* ================= SECTION 2: DIRECT BANK TRANSFER ================= */}
              <div className="card admin-form-card" style={{ borderTop: methods.bank_transfer.enabled ? '4px solid var(--ochre, #b26a00)' : '4px solid #bbb' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-md)' }}>
                  <div>
                    <h2 style={{ fontSize: 'var(--title-md)', margin: 0 }}>Direct Bank Transfer (IBFT)</h2>
                    <span className="muted t-body-xs">Online banking, Meezan, HBL, Nayapay, Sadapay</span>
                  </div>
                  <label className="toggle-label" style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontWeight: 600 }}>
                    <input
                      type="checkbox"
                      checked={!!methods.bank_transfer.enabled}
                      onChange={(e) => handleBankChange('enabled', e.target.checked)}
                      style={{ width: '18px', height: '18px', accentColor: 'var(--ochre, #b26a00)' }}
                    />
                    <span>{methods.bank_transfer.enabled ? 'Enabled' : 'Disabled'}</span>
                  </label>
                </div>

                <div className="field-group mb-sm">
                  <label className="field-label">Display Title in Checkout</label>
                  <input
                    type="text"
                    className="input"
                    value={methods.bank_transfer.name || ''}
                    onChange={(e) => handleBankChange('name', e.target.value)}
                    required
                  />
                </div>

                <div className="grid grid--2" style={{ gap: 'var(--space-sm)' }}>
                  <div className="field-group mb-sm">
                    <label className="field-label">Bank Name</label>
                    <input
                      type="text"
                      className="input"
                      value={methods.bank_transfer.bank_name || ''}
                      onChange={(e) => handleBankChange('bank_name', e.target.value)}
                      placeholder="e.g. Meezan Bank, HBL, Bank Alfalah"
                      required={methods.bank_transfer.enabled}
                    />
                  </div>
                  <div className="field-group mb-sm">
                    <label className="field-label">Account Title</label>
                    <input
                      type="text"
                      className="input"
                      value={methods.bank_transfer.account_title || ''}
                      onChange={(e) => handleBankChange('account_title', e.target.value)}
                      placeholder="e.g. Store Business Account Title"
                      required={methods.bank_transfer.enabled}
                    />
                  </div>
                </div>

                <div className="grid grid--2" style={{ gap: 'var(--space-sm)' }}>
                  <div className="field-group mb-sm">
                    <label className="field-label">Account Number</label>
                    <input
                      type="text"
                      className="input"
                      value={methods.bank_transfer.account_number || ''}
                      onChange={(e) => handleBankChange('account_number', e.target.value)}
                      placeholder="e.g. 01020304050607"
                      required={methods.bank_transfer.enabled}
                    />
                  </div>
                  <div className="field-group mb-sm">
                    <label className="field-label">IBAN (International Account No.)</label>
                    <input
                      type="text"
                      className="input"
                      value={methods.bank_transfer.iban || ''}
                      onChange={(e) => handleBankChange('iban', e.target.value)}
                      placeholder="PK..."
                    />
                  </div>
                </div>

                <div className="field-group mb-sm">
                  <label className="field-label">WhatsApp Verification Number</label>
                  <input
                    type="text"
                    className="input"
                    value={methods.bank_transfer.whatsapp_number || ''}
                    onChange={(e) => handleBankChange('whatsapp_number', e.target.value)}
                    placeholder="e.g. 03001234567 or +923001234567"
                  />
                  <span className="muted t-body-xs" style={{ display: 'block', marginTop: '3px' }}>
                    Customers can send their bank transfer receipt or screenshot to this WhatsApp number.
                  </span>
                </div>

                <div className="field-group mb-sm">
                  <label className="field-label">Transfer Instructions for Customer</label>
                  <textarea
                    className="input"
                    rows="3"
                    value={methods.bank_transfer.instructions || ''}
                    onChange={(e) => handleBankChange('instructions', e.target.value)}
                    placeholder="Provide clear steps for how customers should deposit funds and share proof of payment."
                  />
                </div>
              </div>

            </div>

            {/* Bottom Save Bar */}
            <div style={{ marginTop: 'var(--space-xl)', display: 'flex', gap: 'var(--space-md)', justifyContent: 'flex-end', background: '#fff', padding: 'var(--space-md)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-subtle, #eee)' }}>
              <button
                type="submit"
                className="btn btn--primary"
                disabled={saving}
                style={{ minWidth: '180px' }}
              >
                {saving ? 'Saving...' : 'Save Payment Methods'}
              </button>
            </div>
          </form>
        )}
      </main>
    </div>
  )
}
