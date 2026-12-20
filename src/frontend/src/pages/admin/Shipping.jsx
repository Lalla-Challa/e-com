import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../services/api.js'
import { money } from '../../lib/format.js'

/**
 * Shipping & Delivery Console:
 * - Manage Shipping Zones & Courier Methods (create, edit, delete, activate/deactivate)
 * - Manage Packaging Directives & Options (create, edit, delete, activate/deactivate)
 * - Live Rate Calculator
 */
export function Shipping() {
  const [zones, setZones] = useState([])
  const [methods, setMethods] = useState([])
  const [packaging, setPackaging] = useState([])
  const [newZone, setNewZone] = useState({ name: '', countries: '', regions: '', isDefault: false })
  const [newMethod, setNewMethod] = useState({
    zoneId: '',
    code: '',
    name: '',
    description: '',
    type: 'flat_rate',
    baseCost: '',
    costPerKg: '',
    minOrderFree: '',
    maxWeight: '',
    sortOrder: '0',
    isActive: true,
  })
  const [editMethod, setEditMethod] = useState(null)

  const [newPackage, setNewPackage] = useState({
    code: '',
    name: '',
    description: '',
    isActive: true,
  })
  const [editPackage, setEditPackage] = useState(null)

  const [calc, setCalc] = useState({ country: 'PK', region: '', weight: '1.0', subtotal: '1000' })
  const [calcResult, setCalcResult] = useState(null)
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState(null)

  const load = useCallback(() => {
    api.get('/shipping').then(({ data }) => {
      setZones(data.zones || [])
      setMethods(data.methods || [])
      setPackaging(data.packaging || [])
    }).catch((e) => setError(e.message))
  }, [])

  useEffect(() => { load() }, [load])

  const flash = (text) => {
    setNotice(text)
    setError(null)
    setTimeout(() => setNotice(null), 4000)
  }

  const zoneCountries = (z) => {
    try {
      if (Array.isArray(z.countries)) return z.countries
      return JSON.parse(z.countries || '[]')
    } catch {
      return []
    }
  }

  // --- Zone Actions ---
  const createZone = async (e) => {
    e.preventDefault()
    if (!newZone.name.trim()) return
    try {
      const countries = newZone.countries.split(',').map((c) => c.trim().toUpperCase()).filter(Boolean)
      const regions = newZone.regions.split(',').map((c) => c.trim()).filter(Boolean)
      await api.post('/shipping?zones=1', {
        name: newZone.name.trim(),
        countries: countries.length > 0 ? countries : ['*'],
        regions: regions.length > 0 ? regions : null,
        is_default: newZone.isDefault,
      })
      setNewZone({ name: '', countries: '', regions: '', isDefault: false })
      load()
      flash('Shipping zone created successfully')
    } catch (err) { setError(err.message) }
  }

  const delZone = async (id) => {
    if (!window.confirm('Are you sure you want to delete this shipping zone?')) return
    try {
      await api.delete(`/shipping?zones=1&id=${id}`)
      load()
      flash('Shipping zone deleted')
    } catch (err) { setError(err.message) }
  }

  // --- Shipping Method Actions ---
  const createMethod = async (e) => {
    e.preventDefault()
    if (!newMethod.zoneId || !newMethod.code.trim() || !newMethod.name.trim() || !newMethod.baseCost) return
    try {
      await api.post('/shipping?methods=1', {
        zone_id: Number(newMethod.zoneId),
        code: newMethod.code.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-'),
        name: newMethod.name.trim(),
        description: newMethod.description.trim(),
        type: newMethod.type,
        base_cost: newMethod.baseCost,
        cost_per_kg: newMethod.costPerKg || '0.00',
        min_order_free: newMethod.minOrderFree || '0.00',
        max_weight_kg: newMethod.maxWeight || null,
        sort_order: Number(newMethod.sortOrder || 0),
        is_active: newMethod.isActive,
      })
      setNewMethod({
        zoneId: '',
        code: '',
        name: '',
        description: '',
        type: 'flat_rate',
        baseCost: '',
        costPerKg: '',
        minOrderFree: '',
        maxWeight: '',
        sortOrder: '0',
        isActive: true,
      })
      load()
      flash('Shipping method created successfully')
    } catch (err) { setError(err.message) }
  }

  const saveEditMethod = async (e) => {
    e.preventDefault()
    if (!editMethod) return
    try {
      await api.patch(`/shipping?methods=1&id=${editMethod.id}`, {
        zone_id: Number(editMethod.zone_id),
        code: editMethod.code,
        name: editMethod.name,
        description: editMethod.description || '',
        type: editMethod.type,
        base_cost: editMethod.base_cost,
        cost_per_kg: editMethod.cost_per_kg || '0.00',
        min_order_free: editMethod.min_order_free || '0.00',
        max_weight_kg: editMethod.max_weight_kg || null,
        sort_order: Number(editMethod.sort_order || 0),
        is_active: editMethod.is_active,
      })
      setEditMethod(null)
      load()
      flash('Shipping method updated successfully')
    } catch (err) { setError(err.message) }
  }

  const toggleMethodActive = async (m) => {
    try {
      await api.patch(`/shipping?methods=1&id=${m.id}`, {
        is_active: !m.is_active,
      })
      load()
      flash(`Shipping method ${m.name} ${!m.is_active ? 'activated' : 'deactivated'}`)
    } catch (err) { setError(err.message) }
  }

  const delMethod = async (id) => {
    if (!window.confirm('Delete this shipping method?')) return
    try {
      await api.delete(`/shipping?methods=1&id=${id}`)
      load()
      flash('Shipping method deleted')
    } catch (err) { setError(err.message) }
  }

  // --- Packaging Directives Actions ---
  const createPackageOption = async (e) => {
    e.preventDefault()
    if (!newPackage.code.trim() || !newPackage.name.trim()) return
    try {
      await api.post('/shipping?packaging=1', {
        code: newPackage.code.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-'),
        name: newPackage.name.trim(),
        description: newPackage.description.trim(),
        is_active: newPackage.isActive,
      })
      setNewPackage({ code: '', name: '', description: '', isActive: true })
      load()
      flash('Packaging option created successfully')
    } catch (err) { setError(err.message) }
  }

  const saveEditPackage = async (e) => {
    e.preventDefault()
    if (!editPackage) return
    try {
      await api.patch(`/shipping?packaging=1&id=${editPackage.id}`, {
        name: editPackage.name,
        description: editPackage.description,
        is_active: editPackage.is_active,
      })
      setEditPackage(null)
      load()
      flash('Packaging option updated successfully')
    } catch (err) { setError(err.message) }
  }

  const delPackage = async (id) => {
    if (!window.confirm('Delete this packaging option?')) return
    try {
      await api.delete(`/shipping?packaging=1&id=${id}`)
      load()
      flash('Packaging option deleted')
    } catch (err) { setError(err.message) }
  }

  // --- Calculator ---
  const calculate = async (e) => {
    e.preventDefault()
    try {
      const qs = new URLSearchParams({
        country: calc.country || 'PK',
        weight_kg: calc.weight || '0',
        subtotal: calc.subtotal || '0',
      })
      if (calc.region) qs.set('region', calc.region)
      const { data } = await api.get(`/shipping?calculate=1&${qs}`)
      setCalcResult(data)
    } catch (err) { setError(err.message) }
  }

  return (
    <div className="wrap">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link to="/admin">Admin Dashboard</Link>
        <span className="sep">/</span>
        <span aria-current="page">Shipping &amp; Delivery Management</span>
      </nav>

      <div className="admin-head">
        <div>
          <p className="eyebrow">Delivery &amp; Logistics</p>
          <h1 style={{ marginTop: 'var(--space-sm)' }}>Shipping &amp; Packaging Management</h1>
          <p className="t-body-sm muted">
            Configure delivery zones, courier shipping methods, rates in PKR, and packaging options.
            All active methods are instantly available during customer checkout.
          </p>
        </div>
        <div className="right">
          <Link className="eyebrow link-u" to="/admin">Back to Dashboard</Link>
        </div>
      </div>

      {error && <p className="alert alert-error" style={{ marginBottom: 'var(--space-md)' }}>{error}</p>}
      {notice && <p className="alert alert-ok" style={{ marginBottom: 'var(--space-md)' }}>{notice}</p>}

      {/* 1. SHIPPING METHODS */}
      <div className="panel" style={{ marginBottom: 'var(--space-xl)' }}>
        <div className="panel-head">
          <div>
            <h2 style={{ margin: 0, fontSize: 'var(--title-lg)' }}>Shipping &amp; Courier Methods</h2>
            <p className="t-body-sm muted" style={{ margin: '4px 0 0' }}>
              Create and edit courier services (e.g. TCS, Leopard, Trax, Express, Free Delivery).
            </p>
          </div>
          <span className="eyebrow">{methods.length} methods configured</span>
        </div>

        {/* Add Method Form */}
        <form onSubmit={createMethod} className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 'var(--space-sm)', marginBottom: 'var(--space-lg)', padding: 'var(--space-md)', background: 'var(--bg-subtle, #f9fafb)', borderRadius: '6px' }}>
          <div className="field" style={{ marginBottom: 0 }}>
            <label>Zone *</label>
            <select value={newMethod.zoneId} onChange={(e) => setNewMethod({ ...newMethod, zoneId: e.target.value })} required>
              <option value="">— Select Zone —</option>
              {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
            </select>
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label>Code (ID) *</label>
            <input value={newMethod.code} onChange={(e) => setNewMethod({ ...newMethod, code: e.target.value })} placeholder="e.g. tcs-standard" required />
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label>Method Name *</label>
            <input value={newMethod.name} onChange={(e) => setNewMethod({ ...newMethod, name: e.target.value })} placeholder="e.g. Standard Delivery (TCS)" required />
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label>Description</label>
            <input value={newMethod.description} onChange={(e) => setNewMethod({ ...newMethod, description: e.target.value })} placeholder="e.g. Arrives in 2-3 working days" />
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label>Pricing Type</label>
            <select value={newMethod.type} onChange={(e) => setNewMethod({ ...newMethod, type: e.target.value })}>
              <option value="flat_rate">Flat Rate</option>
              <option value="weight_based">Weight Based</option>
              <option value="free">Free Shipping</option>
            </select>
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label>Base Cost (PKR) *</label>
            <input type="number" step="0.01" value={newMethod.baseCost} onChange={(e) => setNewMethod({ ...newMethod, baseCost: e.target.value })} placeholder="200.00" required />
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label>Free Over Subtotal (PKR)</label>
            <input type="number" step="0.01" value={newMethod.minOrderFree} onChange={(e) => setNewMethod({ ...newMethod, minOrderFree: e.target.value })} placeholder="Optional (e.g. 2500)" />
          </div>
          <div className="field checkline" style={{ marginBottom: 0, alignSelf: 'flex-end', paddingBottom: '8px' }}>
            <input type="checkbox" id="m-active" checked={newMethod.isActive} onChange={(e) => setNewMethod({ ...newMethod, isActive: e.target.checked })} />
            <label htmlFor="m-active">Active</label>
          </div>
          <div style={{ alignSelf: 'flex-end' }}>
            <button className="btn" type="submit" disabled={!newMethod.zoneId || !newMethod.code.trim() || !newMethod.name.trim() || !newMethod.baseCost}>
              + Add Shipping Method
            </button>
          </div>
        </form>

        {/* Methods Table */}
        <div style={{ overflowX: 'auto' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Method Name</th>
                <th>Code</th>
                <th>Zone</th>
                <th>Type</th>
                <th className="num">Base Rate (PKR)</th>
                <th className="num">Free Above (PKR)</th>
                <th>Status</th>
                <th className="right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {methods.map((m) => {
                const z = zones.find((x) => x.id === m.zone_id)
                return (
                  <tr key={m.id}>
                    <td>
                      <strong>{m.name}</strong>
                      {m.description && <span className="hint" style={{ display: 'block', fontSize: '0.85em', color: 'var(--text-muted)' }}>{m.description}</span>}
                    </td>
                    <td className="tabular">{m.code}</td>
                    <td className="tabular">{z?.name || 'All Zones'}</td>
                    <td className="muted">{m.type.replace('_', ' ')}</td>
                    <td className="num">{money(m.base_cost, 'PKR')}</td>
                    <td className="num">{Number(m.min_order_free) > 0 ? money(m.min_order_free, 'PKR') : '—'}</td>
                    <td>
                      <button
                        type="button"
                        onClick={() => toggleMethodActive(m)}
                        className={`tag ${m.is_active ? 'tag--ok' : 'tag--neutral'}`}
                        style={{ cursor: 'pointer', border: 'none', background: 'transparent' }}
                        title="Click to toggle active"
                      >
                        {m.is_active ? 'Active' : 'Disabled'}
                      </button>
                    </td>
                    <td className="right" style={{ whiteSpace: 'nowrap' }}>
                      <button className="btn btn-sm btn--outline" onClick={() => setEditMethod({ ...m })} style={{ marginRight: '6px' }}>
                        Edit
                      </button>
                      <button className="btn btn-sm" onClick={() => delMethod(m.id)}>
                        Delete
                      </button>
                    </td>
                  </tr>
                )
              })}
              {methods.length === 0 && (
                <tr>
                  <td colSpan={8} className="muted" style={{ textAlign: 'center', padding: 'var(--space-md)' }}>
                    No shipping methods configured yet. Add your first courier service above.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* EDIT METHOD MODAL */}
      {editMethod && (
        <div className="search-modal-backdrop" onClick={() => setEditMethod(null)}>
          <div className="search-modal-card" style={{ maxWidth: '580px', padding: 'var(--space-lg)' }} onClick={(e) => e.stopPropagation()}>
            <div className="panel-head" style={{ marginBottom: 'var(--space-md)' }}>
              <h3 style={{ margin: 0 }}>Edit Shipping Method</h3>
              <button className="eyebrow link-u" onClick={() => setEditMethod(null)}>Close</button>
            </div>
            <form onSubmit={saveEditMethod} className="grid grid--2" style={{ gap: 'var(--space-sm)' }}>
              <div className="field">
                <label>Method Name *</label>
                <input value={editMethod.name} onChange={(e) => setEditMethod({ ...editMethod, name: e.target.value })} required />
              </div>
              <div className="field">
                <label>Code (ID) *</label>
                <input value={editMethod.code} onChange={(e) => setEditMethod({ ...editMethod, code: e.target.value })} required />
              </div>
              <div className="field" style={{ gridColumn: 'span 2' }}>
                <label>Description / Delivery Timing</label>
                <input value={editMethod.description || ''} onChange={(e) => setEditMethod({ ...editMethod, description: e.target.value })} placeholder="e.g. Delivery in 2-4 business days" />
              </div>
              <div className="field">
                <label>Zone</label>
                <select value={editMethod.zone_id || ''} onChange={(e) => setEditMethod({ ...editMethod, zone_id: e.target.value })}>
                  <option value="">— Select Zone —</option>
                  {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Pricing Type</label>
                <select value={editMethod.type} onChange={(e) => setEditMethod({ ...editMethod, type: e.target.value })}>
                  <option value="flat_rate">Flat Rate</option>
                  <option value="weight_based">Weight Based</option>
                  <option value="free">Free Shipping</option>
                </select>
              </div>
              <div className="field">
                <label>Base Cost (PKR) *</label>
                <input type="number" step="0.01" value={editMethod.base_cost} onChange={(e) => setEditMethod({ ...editMethod, base_cost: e.target.value })} required />
              </div>
              <div className="field">
                <label>Free Above Subtotal (PKR)</label>
                <input type="number" step="0.01" value={editMethod.min_order_free || ''} onChange={(e) => setEditMethod({ ...editMethod, min_order_free: e.target.value })} placeholder="0.00" />
              </div>
              <div className="field checkline" style={{ gridColumn: 'span 2', marginTop: 'var(--space-sm)' }}>
                <input type="checkbox" id="em-active" checked={editMethod.is_active} onChange={(e) => setEditMethod({ ...editMethod, is_active: e.target.checked })} />
                <label htmlFor="em-active">Method is Active and Available to Shoppers</label>
              </div>
              <div className="row" style={{ gridColumn: 'span 2', marginTop: 'var(--space-md)', gap: 'var(--space-sm)' }}>
                <button className="btn" type="submit">Save Changes</button>
                <button className="btn btn--outline" type="button" onClick={() => setEditMethod(null)}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 2. PACKAGING OPTIONS */}
      <div className="panel" style={{ marginBottom: 'var(--space-xl)' }}>
        <div className="panel-head">
          <div>
            <h2 style={{ margin: 0, fontSize: 'var(--title-lg)' }}>Packaging Options</h2>
            <p className="t-body-sm muted" style={{ margin: '4px 0 0' }}>
              Create and manage customer packaging choices (e.g. Standard Packing, Rigid Core Fabric Roll, Gift Box).
            </p>
          </div>
          <span className="eyebrow">{packaging.length} options</span>
        </div>

        {/* Add Packaging Form */}
        <form onSubmit={createPackageOption} className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 'var(--space-sm)', marginBottom: 'var(--space-lg)', padding: 'var(--space-md)', background: 'var(--bg-subtle, #f9fafb)', borderRadius: '6px' }}>
          <div className="field" style={{ marginBottom: 0 }}>
            <label>Code (ID) *</label>
            <input value={newPackage.code} onChange={(e) => setNewPackage({ ...newPackage, code: e.target.value })} placeholder="e.g. roll-core" required />
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label>Packaging Name *</label>
            <input value={newPackage.name} onChange={(e) => setNewPackage({ ...newPackage, name: e.target.value })} placeholder="e.g. Rigid Tube Roll" required />
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label>Description</label>
            <input value={newPackage.description} onChange={(e) => setNewPackage({ ...newPackage, description: e.target.value })} placeholder="e.g. Fabric rolled on solid core to avoid folds" />
          </div>
          <div className="field checkline" style={{ marginBottom: 0, alignSelf: 'flex-end', paddingBottom: '8px' }}>
            <input type="checkbox" id="p-active" checked={newPackage.isActive} onChange={(e) => setNewPackage({ ...newPackage, isActive: e.target.checked })} />
            <label htmlFor="p-active">Active</label>
          </div>
          <div style={{ alignSelf: 'flex-end' }}>
            <button className="btn" type="submit" disabled={!newPackage.code.trim() || !newPackage.name.trim()}>
              + Add Packaging Option
            </button>
          </div>
        </form>

        {/* Packaging Table */}
        <div style={{ overflowX: 'auto' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Packaging Name</th>
                <th>Code</th>
                <th>Description</th>
                <th>Status</th>
                <th className="right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {packaging.map((p) => (
                <tr key={p.id || p.code}>
                  <td><strong>{p.name}</strong></td>
                  <td className="tabular">{p.code || p.id}</td>
                  <td className="muted">{p.description || '—'}</td>
                  <td>
                    <span className={`tag ${p.is_active ? 'tag--ok' : 'tag--neutral'}`}>
                      {p.is_active ? 'Active' : 'Disabled'}
                    </span>
                  </td>
                  <td className="right" style={{ whiteSpace: 'nowrap' }}>
                    <button className="btn btn-sm btn--outline" onClick={() => setEditPackage({ ...p })} style={{ marginRight: '6px' }}>
                      Edit
                    </button>
                    <button className="btn btn-sm" onClick={() => delPackage(p.id || p.code)}>
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
              {packaging.length === 0 && (
                <tr>
                  <td colSpan={5} className="muted" style={{ textAlign: 'center', padding: 'var(--space-md)' }}>
                    No packaging options configured yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* EDIT PACKAGING MODAL */}
      {editPackage && (
        <div className="search-modal-backdrop" onClick={() => setEditPackage(null)}>
          <div className="search-modal-card" style={{ maxWidth: '500px', padding: 'var(--space-lg)' }} onClick={(e) => e.stopPropagation()}>
            <div className="panel-head" style={{ marginBottom: 'var(--space-md)' }}>
              <h3 style={{ margin: 0 }}>Edit Packaging Option</h3>
              <button className="eyebrow link-u" onClick={() => setEditPackage(null)}>Close</button>
            </div>
            <form onSubmit={saveEditPackage} className="grid" style={{ gap: 'var(--space-sm)' }}>
              <div className="field">
                <label>Packaging Name *</label>
                <input value={editPackage.name} onChange={(e) => setEditPackage({ ...editPackage, name: e.target.value })} required />
              </div>
              <div className="field">
                <label>Description</label>
                <textarea rows={3} value={editPackage.description} onChange={(e) => setEditPackage({ ...editPackage, description: e.target.value })} />
              </div>
              <div className="field checkline">
                <input type="checkbox" id="ep-active" checked={editPackage.is_active} onChange={(e) => setEditPackage({ ...editPackage, is_active: e.target.checked })} />
                <label htmlFor="ep-active">Option is Active and Available to Shoppers</label>
              </div>
              <div className="row" style={{ marginTop: 'var(--space-md)', gap: 'var(--space-sm)' }}>
                <button className="btn" type="submit">Save Changes</button>
                <button className="btn btn--outline" type="button" onClick={() => setEditPackage(null)}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 3. SHIPPING ZONES & CALCULATOR */}
      <div className="grid grid--split" style={{ marginBottom: 'var(--space-xl)' }}>
        {/* Shipping Zones */}
        <div className="panel">
          <div className="panel-head">
            <h3 style={{ margin: 0, fontSize: 'var(--title-lg)' }}>Shipping Zones</h3>
            <span className="eyebrow">{zones.length} zones</span>
          </div>
          <form onSubmit={createZone} className="field" style={{ marginBottom: 'var(--space-lg)' }}>
            <div className="row" style={{ gap: 'var(--space-sm)', flexWrap: 'wrap' }}>
              <input className="input grow" placeholder="Zone name (e.g. Pakistan Domestic)" value={newZone.name} onChange={(e) => setNewZone({ ...newZone, name: e.target.value })} required />
              <input className="input grow" placeholder="Countries (PK, US, GB)" value={newZone.countries} onChange={(e) => setNewZone({ ...newZone, countries: e.target.value })} />
              <div className="field checkline" style={{ marginBottom: 0, alignItems: 'center' }}>
                <input type="checkbox" id="z-def" checked={newZone.isDefault} onChange={(e) => setNewZone({ ...newZone, isDefault: e.target.checked })} />
                <label htmlFor="z-def">Default</label>
              </div>
              <button className="btn btn-sm" type="submit" disabled={!newZone.name.trim()}>Create Zone</button>
            </div>
          </form>
          <table className="data-table">
            <thead>
              <tr>
                <th>Zone Name</th>
                <th>Countries</th>
                <th className="num">Methods</th>
                <th className="muted">Default</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {zones.map((z) => {
                const zMethods = methods.filter((m) => m.zone_id === z.id)
                return (
                  <tr key={z.id}>
                    <td className="tabular">{z.name}</td>
                    <td className="tabular muted">{zoneCountries(z).join(', ') || '*'}</td>
                    <td className="num">{zMethods.length}</td>
                    <td className="muted">{z.is_default ? 'Yes' : '—'}</td>
                    <td className="right">
                      <button className="btn btn-sm" onClick={() => delZone(z.id)} disabled={z.is_default}>
                        Delete
                      </button>
                    </td>
                  </tr>
                )
              })}
              {zones.length === 0 && <tr><td colSpan={5} className="muted">No shipping zones configured yet.</td></tr>}
            </tbody>
          </table>
        </div>

        {/* Shipping Calculator */}
        <div className="panel">
          <div className="panel-head">
            <h3 style={{ margin: 0, fontSize: 'var(--title-lg)' }}>Rate Calculator &amp; Tester</h3>
            <span className="eyebrow">Simulate checkout rates</span>
          </div>
          <form onSubmit={calculate} className="grid grid--2" style={{ gap: 'var(--space-sm)' }}>
            <div className="field" style={{ marginBottom: 0 }}>
              <label>Country (ISO-2)</label>
              <input value={calc.country} onChange={(e) => setCalc({ ...calc, country: e.target.value.toUpperCase() })} placeholder="PK" maxLength="2" />
            </div>
            <div className="field" style={{ marginBottom: 0 }}>
              <label>Region / City</label>
              <input value={calc.region} onChange={(e) => setCalc({ ...calc, region: e.target.value })} placeholder="Karachi" />
            </div>
            <div className="field" style={{ marginBottom: 0 }}>
              <label>Weight (kg)</label>
              <input type="number" step="0.1" value={calc.weight} onChange={(e) => setCalc({ ...calc, weight: e.target.value })} placeholder="1.0" />
            </div>
            <div className="field" style={{ marginBottom: 0 }}>
              <label>Subtotal (PKR)</label>
              <input type="number" step="1" value={calc.subtotal} onChange={(e) => setCalc({ ...calc, subtotal: e.target.value })} placeholder="1500" />
            </div>
            <div style={{ gridColumn: 'span 2', marginTop: 'var(--space-xs)' }}>
              <button className="btn btn-sm" type="submit">Test Rate Calculation</button>
            </div>
          </form>

          {calcResult && (
            <div style={{ marginTop: 'var(--space-md)' }}>
              <p className="eyebrow">Matched Zone: {calcResult.zone?.name || 'Default'}</p>
              {calcResult.methods.length > 0 ? (
                <table className="data-table" style={{ marginTop: 'var(--space-xs)' }}>
                  <thead>
                    <tr><th>Method</th><th className="num">Calculated Cost</th></tr>
                  </thead>
                  <tbody>
                    {calcResult.methods.map((m) => (
                      <tr key={m.id}>
                        <td><strong>{m.name}</strong> ({m.type})</td>
                        <td className="num">{Number(m.cost) === 0 ? 'Free' : money(m.cost, 'PKR')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="t-body-sm muted">No applicable shipping methods for this destination and weight.</p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
