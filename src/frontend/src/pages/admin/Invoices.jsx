import { useCallback, useEffect, useState, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../services/api.js'
import { money, dateLabel } from '../../lib/format.js'

export function Invoices() {
  const [invoices, setInvoices] = useState([])
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [perPage, setPerPage] = useState(25)
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [quickOrderId, setQuickOrderId] = useState('')
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState(null)
  const [loading, setLoading] = useState(false)

  const load = useCallback(() => {
    const qs = new URLSearchParams()
    qs.set('page', String(page))
    qs.set('per_page', String(perPage))
    if (searchQuery.trim()) qs.set('q', searchQuery.trim())
    if (statusFilter !== 'all') qs.set('status', statusFilter)

    api.get(`/invoices?${qs}`)
      .then(({ data, meta }) => {
        setInvoices(data.invoices || [])
        setTotal(meta.total || 0)
        setPage(meta.page || 1)
        setPerPage(meta.per_page || perPage)
      })
      .catch((e) => setError(e.message))
  }, [page, perPage, searchQuery, statusFilter])

  useEffect(() => { load() }, [load])

  const flash = (text) => {
    setNotice(text)
    setError(null)
    window.setTimeout(() => setNotice(null), 5000)
  }

  const handleGenerateInvoice = async (e) => {
    e.preventDefault()
    const cleanId = String(quickOrderId).replace('#', '').trim()
    if (!cleanId) return
    setLoading(true)
    setError(null)
    try {
      const { data } = await api.post(`/invoices?order_id=${cleanId}`)
      flash(`Official Tax Invoice ${data.invoice_number} successfully issued for Order #${cleanId}!`)
      setQuickOrderId('')
      load()
      window.open(`/api/invoices?id=${data.id}&download=1`, '_blank')
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const updateStatus = async (id, status) => {
    setLoading(true)
    try {
      await api.patch(`/invoices?id=${id}`, { status })
      flash(`Invoice #${id} status updated to: ${status.toUpperCase()}`)
      load()
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const printInvoice = (id) => {
    window.open(`/api/invoices?id=${id}&download=1`, '_blank')
  }

  const totalPages = Math.max(1, Math.ceil(total / perPage))

  const metrics = useMemo(() => {
    const totalIssued = invoices.reduce((sum, inv) => sum + Number(inv.total || 0), 0)
    const paidInvoices = invoices.filter((i) => i.status === 'paid')
    const totalCollected = paidInvoices.reduce((sum, inv) => sum + Number(inv.total || 0), 0)
    const pendingCount = invoices.filter((i) => i.status === 'issued' || i.status === 'draft').length
    return {
      totalInvoices: total,
      totalIssued,
      totalCollected,
      pendingCount,
    }
  }, [invoices, total])

  return (
    <div className="wrap">
      <div className="admin-head">
        <div>
          <p className="eyebrow">Sales &bull; Fiscal Invoicing &amp; Billing Ledger</p>
          <h1 style={{ marginTop: 'var(--space-sm)' }}>Official Invoices &amp; Billing</h1>
          <p className="t-body-sm muted">
            Generate, print, and track tax invoices issued to customers. Invoices calculate measurement units, tax breakdowns, shipping fees, and currency conversions.
          </p>
        </div>
        <div className="right">
          <Link className="btn btn-sm btn--outline" to="/admin">Back to Console</Link>
        </div>
      </div>

      {error && <p className="alert alert-error" style={{ marginBottom: 'var(--space-md)' }}>{error}</p>}
      {notice && <p className="alert alert-ok" style={{ marginBottom: 'var(--space-md)' }}>{notice}</p>}

      {/* KPI Ribbon */}
      <div className="kpi-grid" style={{ marginBottom: 'var(--space-lg)' }}>
        <div className="kpi">
          <span className="eyebrow">Total Invoices</span>
          <span className="v">{metrics.totalInvoices}</span>
          <span className="note">All issued tax records</span>
        </div>
        <div className="kpi">
          <span className="eyebrow">Total Invoiced Volume</span>
          <span className="v">{money(metrics.totalIssued, 'PKR')}</span>
          <span className="note">Cumulative gross billed</span>
        </div>
        <div className="kpi">
          <span className="eyebrow">Total Paid Volume</span>
          <span className="v" style={{ color: '#16a34a' }}>{money(metrics.totalCollected, 'PKR')}</span>
          <span className="note">Settled payments</span>
        </div>
        <div className="kpi">
          <span className="eyebrow">Awaiting Settlement</span>
          <span className="v" style={{ color: '#ea580c' }}>{metrics.pendingCount}</span>
          <span className="note">Pending payment collection</span>
        </div>
      </div>

      {/* Quick Action: Generate Invoice for Order */}
      <div className="panel" style={{ marginBottom: 'var(--space-lg)' }}>
        <div className="panel-head">
          <h3 style={{ margin: 0, fontSize: 'var(--title-lg)' }}>Generate Invoice for Order</h3>
          <span className="eyebrow">Enter order reference number</span>
        </div>
        <form onSubmit={handleGenerateInvoice} className="row" style={{ gap: '0.75rem', maxWidth: '600px' }}>
          <input
            className="input grow"
            type="text"
            required
            placeholder="Enter Order ID (e.g. 71 or #000071)..."
            value={quickOrderId}
            onChange={(e) => setQuickOrderId(e.target.value)}
          />
          <button className="btn btn-sm btn-primary-action" type="submit" disabled={!quickOrderId.trim() || loading}>
            {loading ? 'Issuing...' : '+ Issue Tax Invoice'}
          </button>
        </form>
      </div>

      {/* Filter and Search Toolbar */}
      <div className="admin-toolbar-row">
        <div className="admin-filters-flex">
          <input
            type="text"
            className="admin-search-input"
            placeholder="Search by invoice #, order ID, or customer email..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          <select
            className="admin-filter-select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">All Invoice Statuses</option>
            <option value="issued">Issued / Payment Pending</option>
            <option value="paid">Paid &amp; Settled</option>
            <option value="voided">Voided / Cancelled</option>
          </select>
        </div>
      </div>

      {/* Invoices Table */}
      <div className="panel panel--flush">
        <table className="data-table">
          <thead>
            <tr>
              <th>Invoice #</th>
              <th>Order Ref</th>
              <th>Customer</th>
              <th>Status</th>
              <th className="num">Subtotal</th>
              <th className="num">Tax / GST</th>
              <th className="num">Grand Total</th>
              <th>Currency</th>
              <th>Issued Date</th>
              <th className="right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {invoices.map((inv) => {
              const isPaid = inv.status === 'paid'
              const isVoid = inv.status === 'voided'
              const currCode = inv.currency_code || 'PKR'

              return (
                <tr key={inv.id}>
                  <td>
                    <button
                      className="link-u"
                      style={{ background: 'none', border: 'none', padding: 0, fontWeight: 700, cursor: 'pointer', textAlign: 'left' }}
                      title="Open printable invoice document"
                      onClick={() => printInvoice(inv.id)}
                    >
                      {inv.invoice_number}
                    </button>
                  </td>
                  <td>
                    <Link to={`/admin?tab=orders&open=${inv.order_id}`} className="tabular">
                      #{String(inv.order_id).padStart(6, '0')}
                    </Link>
                  </td>
                  <td className="muted">
                    {inv.customer_email || 'Guest Client'}
                  </td>
                  <td>
                    {isPaid ? (
                      <span className="tag tag--ok">PAID</span>
                    ) : isVoid ? (
                      <span className="tag">VOIDED</span>
                    ) : (
                      <span className="tag tag--saddle">PENDING</span>
                    )}
                  </td>
                  <td className="num tabular">{money(inv.subtotal, currCode)}</td>
                  <td className="num tabular muted">{money(inv.tax, currCode)}</td>
                  <td className="num tabular" style={{ fontWeight: 700 }}>{money(inv.total, currCode)}</td>
                  <td className="tabular muted">{currCode}</td>
                  <td className="tabular muted">{inv.issued_at ? dateLabel(inv.issued_at) : '—'}</td>
                  <td className="right">
                    <div style={{ display: 'inline-flex', gap: '0.4rem' }}>
                      <button
                        className="btn btn-sm btn--outline"
                        title="Print / PDF Invoice document"
                        onClick={() => printInvoice(inv.id)}
                      >
                        Print / PDF
                      </button>
                      {!isPaid && !isVoid && (
                        <button
                          className="btn btn-sm btn-primary-action"
                          style={{ fontSize: '0.75rem', padding: '0.2rem 0.6rem' }}
                          title="Mark this invoice as collected & paid"
                          onClick={() => updateStatus(inv.id, 'paid')}
                        >
                          Mark Paid
                        </button>
                      )}
                      {!isVoid && (
                        <button
                          className="btn btn-sm btn-danger-action"
                          style={{ fontSize: '0.75rem', padding: '0.2rem 0.6rem' }}
                          title="Void invoice"
                          onClick={() => updateStatus(inv.id, 'voided')}
                        >
                          Void
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
            {invoices.length === 0 && (
              <tr>
                <td colSpan={10} className="muted" style={{ textAlign: 'center', padding: '2.5rem' }}>
                  No invoices found matching your criteria. Use the form above to generate an invoice for any order.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div style={{ display: 'flex', justifyContent: 'center', gap: '0.5rem', marginTop: 'var(--space-md)' }}>
          <button className="btn btn-sm btn--outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>&larr; Previous</button>
          <span className="t-body-sm" style={{ alignSelf: 'center' }}>Page {page} of {totalPages}</span>
          <button className="btn btn-sm btn--outline" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>Next &rarr;</button>
        </div>
      )}
    </div>
  )
}
