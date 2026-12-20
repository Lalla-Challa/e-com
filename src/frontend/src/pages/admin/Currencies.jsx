import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../services/api.js'
import { money } from '../../lib/format.js'

const PRESET_CURRENCIES = [
  { code: 'PKR', symbol: '₨', name: 'Pakistani Rupee (Base Currency)' },
  { code: 'USD', symbol: '$', name: 'US Dollar' },
  { code: 'EUR', symbol: '€', name: 'Euro' },
  { code: 'GBP', symbol: '£', name: 'British Pound' },
  { code: 'AED', symbol: 'د.إ', name: 'UAE Dirham' },
  { code: 'SAR', symbol: '﷼', name: 'Saudi Riyal' },
  { code: 'CAD', symbol: 'CA$', name: 'Canadian Dollar' },
  { code: 'CNY', symbol: '¥', name: 'Chinese Yuan' },
]

export function Currencies() {
  const [currencies, setCurrencies] = useState([])
  const [draft, setDraft] = useState({ code: '', symbol: '₨', rate: '1.000000', isDefault: false, isActive: true })
  const [editId, setEditId] = useState(null)
  const [editDraft, setEditDraft] = useState({})
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState(null)
  const [loading, setLoading] = useState(false)

  const load = useCallback(() => {
    api.get('/currencies')
      .then(({ data }) => setCurrencies(data.currencies || []))
      .catch((e) => setError(e.message))
  }, [])

  useEffect(() => { load() }, [load])

  const flash = (text) => {
    setNotice(text)
    setError(null)
    window.setTimeout(() => setNotice(null), 5000)
  }

  const defaultCurrency = currencies.find((c) => c.is_default) || { code: 'PKR', symbol: '₨' }

  const handleSelectPreset = (p) => {
    setDraft({
      ...draft,
      code: p.code,
      symbol: p.symbol,
      rate: p.code === defaultCurrency.code ? '1.000000' : draft.rate,
    })
  }

  const create = async (e) => {
    e.preventDefault()
    if (!draft.code.trim()) return
    setLoading(true)
    setError(null)
    try {
      await api.post('/currencies', {
        code: draft.code.trim().toUpperCase(),
        symbol: draft.symbol || (draft.code === 'PKR' ? '₨' : '$'),
        rate_vs_default: draft.rate,
        is_default: draft.isDefault,
        is_active: draft.isActive,
      })
      setDraft({ code: '', symbol: '₨', rate: '1.000000', isDefault: false, isActive: true })
      load()
      flash(`Currency ${draft.code.toUpperCase()} successfully added/updated!`)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const setAsDefaultCurrency = async (curr) => {
    if (!window.confirm(`Set ${curr.code} (${curr.symbol}) as the primary store currency? All exchange rates and catalog prices will be relative to ${curr.code}.`)) {
      return
    }
    setLoading(true)
    try {
      await api.patch(`/currencies?id=${curr.id}`, {
        is_default: true,
        rate_vs_default: '1.000000',
        is_active: true,
      })
      load()
      flash(`${curr.code} is now the primary store currency!`)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const update = async (id) => {
    const d = editDraft[id] || {}
    const body = {}
    if (d.rate !== undefined) body.rate_vs_default = d.rate
    if (d.symbol !== undefined) body.symbol = d.symbol
    if (d.isDefault !== undefined) body.is_default = d.isDefault
    if (d.isActive !== undefined) body.is_active = d.isActive
    if (Object.keys(body).length === 0) {
      setEditId(null)
      return
    }
    setLoading(true)
    try {
      await api.patch(`/currencies?id=${id}`, body)
      setEditDraft((prev) => ({ ...prev, [id]: {} }))
      setEditId(null)
      load()
      flash('Exchange rate updated successfully!')
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const deactivate = async (id) => {
    if (!window.confirm('Deactivate this currency? Orders already placed in it remain historically accurate.')) return
    try {
      await api.del(`/currencies?id=${id}`)
      load()
      flash('Currency deactivated.')
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <div className="wrap">
      <div className="admin-head">
        <div>
          <p className="eyebrow">Store Governance &bull; Multi-Currency Engine</p>
          <h1 style={{ marginTop: 'var(--space-sm)' }}>Currencies &amp; Exchange Rates</h1>
          <p className="t-body-sm muted">
            Current Base Currency: <strong style={{ color: 'var(--ink)' }}>{defaultCurrency.code} ({defaultCurrency.symbol})</strong>.
            All catalog pricing and fiscal invoices derive from the base currency, and customers can view converted rates.
          </p>
        </div>
        <div className="right">
          <Link className="btn btn-sm btn--outline" to="/admin">Back to Console</Link>
        </div>
      </div>

      {error && <p className="alert alert-error" style={{ marginBottom: 'var(--space-md)' }}>{error}</p>}
      {notice && <p className="alert alert-ok" style={{ marginBottom: 'var(--space-md)' }}>{notice}</p>}

      {/* Add / Configure Currency Form */}
      <div className="panel" style={{ marginBottom: 'var(--space-lg)' }}>
        <div className="panel-head">
          <h3 style={{ margin: 0, fontSize: 'var(--title-lg)' }}>Add or Configure Currency</h3>
          <span className="eyebrow">Base: 1 {defaultCurrency.code} = Rate in foreign currency</span>
        </div>

        {/* Quick Presets */}
        <div style={{ marginBottom: '1rem', display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <span className="eyebrow" style={{ marginRight: '0.4rem' }}>Quick Presets:</span>
          {PRESET_CURRENCIES.map((p) => (
            <button
              key={p.code}
              type="button"
              className="btn btn-sm btn--outline"
              style={{ fontSize: '0.75rem', padding: '0.2rem 0.5rem' }}
              onClick={() => handleSelectPreset(p)}
            >
              {p.code} ({p.symbol})
            </button>
          ))}
        </div>

        <form onSubmit={create} className="grid" style={{ gridTemplateColumns: '1.2fr 1fr 1.5fr 1fr 1fr auto', gap: '0.75rem', alignItems: 'flex-end' }}>
          <div className="field" style={{ marginBottom: 0 }}>
            <label>ISO Code *</label>
            <input
              required
              value={draft.code}
              onChange={(e) => setDraft({ ...draft, code: e.target.value.toUpperCase() })}
              placeholder="PKR, USD, EUR..."
              maxLength={3}
            />
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label>Symbol *</label>
            <input
              required
              value={draft.symbol}
              onChange={(e) => setDraft({ ...draft, symbol: e.target.value })}
              placeholder="₨, $, €..."
            />
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label>Exchange Rate vs {defaultCurrency.code} *</label>
            <input
              type="number"
              step="0.000001"
              required
              value={draft.rate}
              onChange={(e) => setDraft({ ...draft, rate: e.target.value })}
              placeholder="1.000000"
            />
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label>Default Base</label>
            <select
              value={draft.isDefault ? '1' : '0'}
              onChange={(e) => setDraft({ ...draft, isDefault: e.target.value === '1' })}
            >
              <option value="0">Secondary</option>
              <option value="1">Base Default</option>
            </select>
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label>Status</label>
            <select
              value={draft.isActive ? '1' : '0'}
              onChange={(e) => setDraft({ ...draft, isActive: e.target.value === '1' })}
            >
              <option value="1">Active</option>
              <option value="0">Inactive</option>
            </select>
          </div>
          <div>
            <button className="btn btn-sm btn-primary-action" type="submit" disabled={!draft.code.trim() || loading}>
              {loading ? 'Saving...' : 'Add / Save Currency'}
            </button>
          </div>
        </form>
      </div>

      {/* Currencies Registry Table */}
      <div className="panel panel--flush">
        <table className="data-table">
          <thead>
            <tr>
              <th>Currency</th>
              <th>Symbol</th>
              <th className="num">FX Rate (1 {defaultCurrency.code} =)</th>
              <th className="num">Inverse (1 Unit =)</th>
              <th>Role</th>
              <th>Status</th>
              <th className="right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {currencies.map((c) => {
              const isDefault = Boolean(c.is_default)
              const rateNum = Number(c.rate_vs_default || 1)
              const inverse = rateNum > 0 ? (1 / rateNum).toFixed(2) : '—'
              const isEditing = editId === c.id

              return (
                <tr key={c.id}>
                  <td>
                    <strong>{c.code}</strong>
                    {isDefault && <span style={{ marginLeft: '0.5rem', fontSize: '0.7rem', color: '#16a34a', fontWeight: 700 }}>● PRIMARY BASE</span>}
                  </td>
                  <td>
                    {isEditing ? (
                      <input
                        style={{ width: '60px' }}
                        value={editDraft[c.id]?.symbol ?? c.symbol}
                        onChange={(e) => setEditDraft({ ...editDraft, [c.id]: { ...editDraft[c.id], symbol: e.target.value } })}
                      />
                    ) : (
                      <span className="tabular" style={{ fontSize: '1rem', fontWeight: 600 }}>{c.symbol}</span>
                    )}
                  </td>
                  <td className="num">
                    {isEditing ? (
                      <input
                        type="number"
                        step="0.000001"
                        style={{ width: '120px' }}
                        value={editDraft[c.id]?.rate ?? c.rate_vs_default}
                        onChange={(e) => setEditDraft({ ...editDraft, [c.id]: { ...editDraft[c.id], rate: e.target.value } })}
                      />
                    ) : (
                      <span className="tabular">{Number(c.rate_vs_default).toFixed(6)}</span>
                    )}
                  </td>
                  <td className="num tabular muted">
                    {isDefault ? '1.00 ' + c.code : `${inverse} ${defaultCurrency.code}`}
                  </td>
                  <td>
                    {isDefault ? (
                      <span className="tag tag--ok">Primary Store Base</span>
                    ) : (
                      <button
                        className="btn btn-sm btn--outline"
                        style={{ fontSize: '0.75rem', padding: '0.15rem 0.5rem' }}
                        title={`Make ${c.code} the base currency for the whole store`}
                        onClick={() => setAsDefaultCurrency(c)}
                      >
                        ★ Set as Base
                      </button>
                    )}
                  </td>
                  <td>
                    {c.is_active ? (
                      <span className="tag tag--ok">Active</span>
                    ) : (
                      <span className="tag">Disabled</span>
                    )}
                  </td>
                  <td className="right">
                    <div style={{ display: 'inline-flex', gap: '0.4rem' }}>
                      {isEditing ? (
                        <>
                          <button className="btn btn-sm btn-primary-action" onClick={() => update(c.id)}>Save</button>
                          <button className="btn btn-sm btn--outline" onClick={() => { setEditId(null); setEditDraft((s) => ({ ...s, [c.id]: {} })) }}>Cancel</button>
                        </>
                      ) : (
                        <>
                          <button className="btn btn-sm btn-secondary-action" onClick={() => setEditId(c.id)}>Edit Rate</button>
                          {!isDefault && (
                            <button className="btn btn-sm btn-danger-action" onClick={() => deactivate(c.id)}>Deactivate</button>
                          )}
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
            {currencies.length === 0 && (
              <tr><td colSpan={7} className="muted" style={{ textAlign: 'center', padding: '2rem' }}>No currencies configured.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
