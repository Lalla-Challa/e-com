import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api } from '../../services/api.js'
import { useAuth } from '../../stores/store.js'
import { dateLabel, money, statusTone, titleCase, formatUnit, UNIT_LABELS } from '../../lib/format.js'
import { AdminNav } from '../../components/AdminNav.jsx'

const STATUSES = ['pending', 'paid', 'shipped', 'delivered', 'cancelled', 'refunded']

const ADJUST_REASONS = [
  ['manual_adjustment', 'Manual adjustment'],
  ['restock', 'Restock'],
]

const TABS = [
  ['overview', 'Overview'],
  ['orders', 'Orders'],
  ['products', 'Products'],
  ['inventory', 'Inventory'],
  ['coupons', 'Coupons & Discounts'],
  ['customers', 'Customers'],
  ['outbox', 'Outbox'],
  ['cms', 'CMS Pages'],
]

export function Dashboard() {
  const user = useAuth((s) => s.user)
  const ready = useAuth((s) => s.ready)
  const [searchParams, setSearchParams] = useSearchParams()

  const tabParam = searchParams.get('tab')
  const [tab, setTabState] = useState(tabParam && TABS.some(([k]) => k === tabParam) ? tabParam : 'overview')

  const setTab = (newTab) => {
    setTabState(newTab)
    const next = new URLSearchParams(searchParams)
    if (newTab === 'overview') {
      next.delete('tab')
    } else {
      next.set('tab', newTab)
    }
    setSearchParams(next)
  }

  useEffect(() => {
    const urlTab = searchParams.get('tab')
    if (urlTab && TABS.some(([k]) => k === urlTab) && urlTab !== tab) {
      setTabState(urlTab)
    }
  }, [searchParams, tab])

  const [statusFilter, setStatusFilter] = useState('')
  const [orders, setOrders] = useState([])
  const [orderDetail, setOrderDetail] = useState(null)
  const [openOrder, setOpenOrder] = useState(null)

  // Products state
  const [products, setProducts] = useState([])
  const [productSearch, setProductSearch] = useState('')
  const [productCatFilter, setProductCatFilter] = useState('')
  const [productStockFilter, setProductStockFilter] = useState('all')
  const [productStatusFilter, setProductStatusFilter] = useState('all')
  const [isAddProductOpen, setIsAddProductOpen] = useState(false)
  const [editingProduct, setEditingProduct] = useState(null)
  const [quickAdjustProduct, setQuickAdjustProduct] = useState(null)
  const [deleteCandidate, setDeleteCandidate] = useState(null)
  const [productLoading, setProductLoading] = useState(false)

  const emptyProductForm = {
    name: '',
    sku: '',
    category_id: '',
    price: '',
    cost: '',
    currency: 'PKR',
    unit: 'piece',
    stock: 0,
    low_stock_threshold: 5,
    image_url: '',
    description: '',
    is_active: true,
  }
  const [newProduct, setNewProduct] = useState(emptyProductForm)
  const [uploadingImage, setUploadingImage] = useState(false)

  const handleImageUpload = async (fileList, target) => {
    if (!fileList || fileList.length === 0) return
    setUploadingImage(true)
    setError('')
    try {
      const fd = new FormData()
      for (const f of fileList) {
        fd.append('files[]', f)
      }
      const { data } = await api.upload('/upload', fd)
      if (data?.url) {
        if (target === 'new') {
          setNewProduct((prev) => ({ ...prev, image_url: data.url }))
        } else {
          setEditingProduct((prev) => ({ ...prev, image_url: data.url }))
        }
        flash(data.urls?.length > 1 ? `${data.urls.length} images uploaded. Primary image set.` : 'Image uploaded.')
      }
    } catch (err) {
      setError(err.message || 'Image upload failed.')
    } finally {
      setUploadingImage(false)
    }
  }

  const [error, setError] = useState(null)
  const [notice, setNotice] = useState(null)
  const [categories, setCategories] = useState([])
  const [currencies, setCurrencies] = useState([])
  const [coupons, setCoupons] = useState([])

  // Bulk operation state
  const [selectedProductIds, setSelectedProductIds] = useState([])
  const [bulkCatId, setBulkCatId] = useState('')
  const [bulkPriceMode, setBulkPriceMode] = useState('percent')
  const [bulkPriceVal, setBulkPriceVal] = useState('')
  const [bulkStockDelta, setBulkStockDelta] = useState('')
  const [selectedOrderIds, setSelectedOrderIds] = useState([])
  const [bulkOrderStatus, setBulkOrderStatus] = useState('shipped')
  const [bulkBusy, setBulkBusy] = useState(false)

  const toggleSelectProduct = (id) => {
    setSelectedProductIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const toggleSelectAllProducts = (list) => {
    const visibleIds = list.map((p) => p.id)
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedProductIds.includes(id))
    setSelectedProductIds(allSelected ? [] : visibleIds)
  }

  const runBulkProducts = async (action, extra = {}) => {
    if (selectedProductIds.length === 0) return
    if (action === 'delete' && !window.confirm(`Delete or archive ${selectedProductIds.length} selected product(s)?`)) {
      return
    }
    setBulkBusy(true)
    setError(null)
    try {
      const { data } = await api.post('/bulk', {
        entity: 'products',
        action,
        ids: selectedProductIds,
        ...extra,
      })
      flash(data.message || 'Bulk product action completed.')
      setSelectedProductIds([])
      setBulkPriceVal('')
      setBulkStockDelta('')
      loadProducts()
    } catch (err) {
      setError(err.message || 'Bulk action failed.')
    } finally {
      setBulkBusy(false)
    }
  }

  const toggleSelectOrder = (id) => {
    setSelectedOrderIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const toggleSelectAllOrders = (list) => {
    const visibleIds = list.map((o) => o.id)
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedOrderIds.includes(id))
    setSelectedOrderIds(allSelected ? [] : visibleIds)
  }

  const runBulkOrders = async (action, extra = {}) => {
    if (selectedOrderIds.length === 0) return
    setBulkBusy(true)
    setError(null)
    try {
      const { data } = await api.post('/bulk', {
        entity: 'orders',
        action,
        ids: selectedOrderIds,
        ...extra,
      })
      flash(data.message || 'Bulk order action completed.')
      setSelectedOrderIds([])
      loadOrders()
    } catch (err) {
      setError(err.message || 'Bulk order action failed.')
    } finally {
      setBulkBusy(false)
    }
  }
  const [customers, setCustomers] = useState([])
  const [outbox, setOutbox] = useState([])
  const [message, setMessage] = useState(null)
  const [lowStock, setLowStock] = useState([])
  const [movements, setMovements] = useState([])
  const [cmsPages, setCmsPages] = useState([])
  const [settingsDraft, setSettingsDraft] = useState({})
  const [valuation, setValuation] = useState(null)
  const [adjust, setAdjust] = useState({})
  const [form, setForm] = useState({})

  const flash = (text) => {
    setNotice(text)
    setError(null)
    window.setTimeout(() => setNotice(null), 5000)
  }

  const loadOrders = useCallback(() => {
    api.get(`/orders${statusFilter ? `?status=${statusFilter}` : ''}`)
      .then(({ data }) => setOrders(data.orders || []))
      .catch((e) => setError(e.message))
  }, [statusFilter])

  const loadProducts = useCallback(() => {
    api.get('/products?per_page=100&all=1')
      .then(({ data }) => setProducts(data.products || []))
      .catch((e) => setError(e.message))
  }, [])

  const loadAdmin = useCallback(() => {
    api.get('/categories?flat=1').then(({ data }) => setCategories(data.categories || [])).catch(() => {})
    api.get('/currencies').then(({ data }) => setCurrencies(data.currencies || [])).catch(() => {})
    api.get('/coupons').then(({ data }) => setCoupons(data.coupons || [])).catch(() => {})
    api.get('/customers').then(({ data }) => setCustomers(data.customers || [])).catch(() => {})
    api.get('/outbox').then(({ data }) => setOutbox(data.messages || [])).catch(() => {})
    api.get('/inventory?report=low_stock').then(({ data }) => setLowStock(data.products || [])).catch(() => {})
    api.get('/inventory?report=valuation').then(({ data }) => setValuation(data.summary)).catch(() => {})
    api.get('/inventory?report=movements').then(({ data }) => setMovements(data.movements || [])).catch(() => {})
    api.get('/pages?all=1').then(({ data }) => setCmsPages(data.pages || [])).catch(() => {})
    api.get('/settings?all=1').then(({ data }) => setSettingsDraft(data.settings || {})).catch(() => {})
  }, [])

  useEffect(() => { loadOrders() }, [loadOrders])
  useEffect(() => { loadProducts() }, [loadProducts])
  useEffect(() => {
    if (!ready || user?.role !== 'admin') return
    loadAdmin()
  }, [ready, user?.role, loadAdmin])

  useEffect(() => {
    if (!openOrder) { setOrderDetail(null); return }
    api.get(`/orders?id=${openOrder}`)
      .then(({ data }) => setOrderDetail(data.order))
      .catch((e) => setError(e.message))
  }, [openOrder])

  const revenue = useMemo(() => {
    const list = orders || []
    const counted = list.filter((o) => !['cancelled', 'refunded'].includes(o.status))
    const gross = counted.reduce((sum, o) => sum + Number(o.total || 0), 0)
    const units = counted.reduce((sum, o) => sum + Number(o.item_count || 0), 0)
    return {
      gross,
      orders: counted.length,
      aov: counted.length > 0 ? gross / counted.length : 0,
      units,
      pending: list.filter((o) => o.status === 'pending').length,
    }
  }, [orders])

  // Filtered Products
  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      if (productSearch) {
        const q = productSearch.toLowerCase()
        const matchesName = (p.name || '').toLowerCase().includes(q)
        const matchesSku = (p.sku || '').toLowerCase().includes(q)
        if (!matchesName && !matchesSku) return false
      }
      if (productCatFilter && p.category !== productCatFilter && String(p.category_id) !== productCatFilter) {
        return false
      }
      if (productStatusFilter === 'active' && !p.is_active) return false
      if (productStatusFilter === 'inactive' && p.is_active) return false

      const stockNum = Number(p.stock || 0)
      const threshold = Number(p.low_stock_threshold || 5)
      if (productStockFilter === 'in_stock' && stockNum <= 0) return false
      if (productStockFilter === 'low_stock' && (stockNum <= 0 || stockNum > threshold)) return false
      if (productStockFilter === 'out_of_stock' && stockNum > 0) return false

      return true
    })
  }, [products, productSearch, productCatFilter, productStatusFilter, productStockFilter])

  // Product Actions
  const handleCreateProduct = async (e) => {
    e.preventDefault()
    if (!newProduct.name.trim() || !newProduct.price) {
      setError('Product name and selling price are required.')
      return
    }
    setProductLoading(true)
    setError(null)
    try {
      const payload = {
        name: newProduct.name.trim(),
        sku: newProduct.sku.trim() || undefined,
        category_id: newProduct.category_id ? Number(newProduct.category_id) : undefined,
        price: String(newProduct.price),
        cost: newProduct.cost ? String(newProduct.cost) : undefined,
        currency: newProduct.currency || 'PKR',
        unit: newProduct.unit || 'piece',
        stock: Number(newProduct.stock || 0),
        low_stock_threshold: Number(newProduct.low_stock_threshold || 5),
        image_url: newProduct.image_url.trim() || undefined,
        description: newProduct.description.trim() || undefined,
        is_active: Boolean(newProduct.is_active),
      }
      const { data } = await api.post('/products', payload)
      flash(`Product "${data.product.name}" created successfully (SKU: ${data.product.sku})`)
      setIsAddProductOpen(false)
      setNewProduct(emptyProductForm)
      loadProducts()
      loadAdmin()
    } catch (err) {
      setError(err.message)
    } finally {
      setProductLoading(false)
    }
  }

  const handleUpdateProduct = async (e) => {
    e.preventDefault()
    if (!editingProduct) return
    setProductLoading(true)
    setError(null)
    try {
      const payload = {
        id: editingProduct.id,
        name: editingProduct.name,
        sku: editingProduct.sku,
        category_id: editingProduct.category_id ? Number(editingProduct.category_id) : null,
        price: String(editingProduct.price),
        cost: editingProduct.cost ? String(editingProduct.cost) : null,
        currency: editingProduct.currency || 'PKR',
        unit: editingProduct.unit || 'piece',
        stock: Number(editingProduct.stock || 0),
        low_stock_threshold: Number(editingProduct.low_stock_threshold || 5),
        image_url: editingProduct.image_url || null,
        description: editingProduct.description || '',
        is_active: Boolean(editingProduct.is_active),
      }
      await api.patch('/products', payload)
      flash(`Product "${editingProduct.name}" updated successfully`)
      setEditingProduct(null)
      loadProducts()
      loadAdmin()
    } catch (err) {
      setError(err.message)
    } finally {
      setProductLoading(false)
    }
  }

  const handleDeleteProduct = async () => {
    if (!deleteCandidate) return
    setProductLoading(true)
    setError(null)
    try {
      const res = await api.del(`/products?id=${deleteCandidate.id}`)
      flash(res.data?.message || `Product #${deleteCandidate.id} processed successfully.`)
      setDeleteCandidate(null)
      loadProducts()
      loadAdmin()
    } catch (err) {
      setError(err.message)
    } finally {
      setProductLoading(false)
    }
  }

  const handleQuickAdjustStock = async (e) => {
    e.preventDefault()
    if (!quickAdjustProduct || !quickAdjustProduct.delta) return
    setProductLoading(true)
    setError(null)
    try {
      await api.post('/inventory', {
        product_id: quickAdjustProduct.id,
        delta: Number(quickAdjustProduct.delta),
        reason: quickAdjustProduct.reason || 'manual_adjustment',
        note: quickAdjustProduct.note || undefined,
      })
      flash(`Stock adjusted for ${quickAdjustProduct.name}: ${Number(quickAdjustProduct.delta) > 0 ? '+' : ''}${quickAdjustProduct.delta} units`)
      setQuickAdjustProduct(null)
      loadProducts()
      loadAdmin()
    } catch (err) {
      setError(err.message)
    } finally {
      setProductLoading(false)
    }
  }

  const setOrderStatus = async (id, status) => {
    try {
      await api.patch('/orders', { id, status })
      flash(`Consignment #${id} → ${status}`)
      loadOrders()
      loadAdmin()
      if (openOrder === id) {
        const { data } = await api.get(`/orders?id=${id}`)
        setOrderDetail(data.order)
      }
    } catch (e) {
      setError(e.message)
    }
  }

  const handleUpdatePayment = async (id, paymentStatus) => {
    try {
      await api.patch('/orders', { id, action: 'update_payment', payment_status: paymentStatus })
      flash(`Order #${id} payment status updated to ${paymentStatus}`)
      loadOrders()
      loadAdmin()
      if (openOrder === id) {
        const { data } = await api.get(`/orders?id=${id}`)
        setOrderDetail(data.order)
      }
    } catch (e) {
      setError(e.message)
    }
  }

  const createCategory = async (e) => {
    e.preventDefault()
    try {
      await api.post('/categories', { name: form.catName })
      flash('Category created')
      setForm((f) => ({ ...f, catName: '' }))
      api.get('/categories?flat=1').then(({ data }) => setCategories(data.categories || []))
    } catch (err) { setError(err.message) }
  }

  const deleteCategory = async (id, name) => {
    if (!window.confirm(`Delete category "${name}"? Products in this category will remain available.`)) return
    try {
      await api.delete(`/categories?id=${id}`)
      flash(`Category "${name}" deleted`)
      api.get('/categories?flat=1').then(({ data }) => setCategories(data.categories || []))
    } catch (err) { setError(err.message) }
  }

  const createCoupon = async (e) => {
    e.preventDefault()
    try {
      await api.post('/coupons', {
        code: form.code || undefined,
        type: form.type || 'fixed',
        value: form.value || '0',
        minimum_order: form.min || '0',
        max_uses: form.maxUses ? Number(form.maxUses) : null,
        expires_at: form.expires || null,
      })
      flash('Coupon code created')
      setForm((f) => ({ ...f, code: '', value: '', min: '', maxUses: '', expires: '' }))
      api.get('/coupons').then(({ data }) => setCoupons(data.coupons || []))
    } catch (err) { setError(err.message) }
  }

  const deleteCoupon = async (id, code) => {
    if (!window.confirm(`Delete or deactivate coupon "${code}"?`)) return
    try {
      await api.delete(`/coupons?id=${id}`)
      flash(`Coupon "${code}" deleted / deactivated`)
      api.get('/coupons').then(({ data }) => setCoupons(data.coupons || []))
    } catch (err) { setError(err.message) }
  }

  const adjustStock = async (p) => {
    const a = adjust[p.id] || {}
    if (!a.delta) return
    try {
      await api.post('/inventory', {
        product_id: p.id,
        delta: Number(a.delta),
        reason: a.reason || 'manual_adjustment',
        note: a.note || undefined,
      })
      flash(`${p.name}: stock ${Number(a.delta) > 0 ? '+' : ''}${a.delta} written to the ledger`)
      setAdjust((prev) => ({ ...prev, [p.id]: {} }))
      loadProducts()
      loadAdmin()
    } catch (err) { setError(err.message) }
  }

  const createPage = async () => {
    try {
      const { data } = await api.post('/pages', { title: form.pageTitle || 'Untitled' })
      flash(`Page #${data.page.id} created as a draft`)
      setForm((f) => ({ ...f, pageTitle: '' }))
      api.get('/pages?all=1').then(({ data: d }) => setCmsPages(d.pages || []))
    } catch (err) { setError(err.message) }
  }

  const savePage = async (p) => {
    try {
      await api.patch('/pages', { id: p.id, title: p.title, status: p.status })
      flash(`Page “${p.title}” saved`)
      api.get('/pages?all=1').then(({ data }) => setCmsPages(data.pages || []))
    } catch (err) { setError(err.message) }
  }

  const deletePage = async (id, title) => {
    if (!window.confirm(`Delete CMS page "${title}"?`)) return
    try {
      await api.delete(`/pages?id=${id}`)
      flash(`CMS page "${title}" deleted`)
      api.get('/pages?all=1').then(({ data }) => setCmsPages(data.pages || []))
    } catch (err) { setError(err.message) }
  }

  const saveSettings = async () => {
    try {
      await api.patch('/settings', { settings: settingsDraft })
      flash('Storefront copy saved')
      api.get('/settings?all=1').then(({ data }) => setSettingsDraft(data.settings || {}))
    } catch (err) { setError(err.message) }
  }

  const openMessage = async (id) => {
    try {
      const { data } = await api.get(`/outbox?id=${id}`)
      setMessage(data.message)
    } catch (err) { setError(err.message) }
  }

  if (!ready) return <div className="wrap"><p className="muted">Loading dashboard…</p></div>

  if (!user || user.role !== 'admin') {
    return (
      <div className="wrap">
        <h1>Admin Dashboard</h1>
        <p className="muted">Administrators only. <Link className="link-u" to="/auth">Sign in</Link> with an administrator account.</p>
      </div>
    )
  }

  return (
    <>
      <AdminNav currentTab={tab} onTabChange={setTab} />

      <div className="wrap">
        {error && <p className="alert alert-error" style={{ marginBottom: 'var(--space-md)' }}>{error}</p>}
        {notice && <p className="alert alert-ok" style={{ marginBottom: 'var(--space-md)' }}>{notice}</p>}

        {tab === 'overview' && (
          <>
            <div className="kpi-grid">
              <div className="kpi">
                <span className="eyebrow">Gross Revenue</span>
                <span className="v">{money(revenue.gross)}</span>
                <span className="note">Excludes cancelled &amp; refunded orders</span>
              </div>
              <div className="kpi">
                <span className="eyebrow">Total Orders</span>
                <span className="v">{revenue.orders}</span>
                <span className="note">{revenue.pending} awaiting payment</span>
              </div>
              <div className="kpi">
                <span className="eyebrow">Average Order Value</span>
                <span className="v">{money(revenue.aov)}</span>
                <span className="note">{revenue.units} items sold</span>
              </div>
              <div className="kpi">
                <span className="eyebrow">Inventory Valuation</span>
                <span className="v">{valuation ? money(valuation.total_value) : '—'}</span>
                <span className="note">
                  {valuation ? `${valuation.product_count} products` : 'Calculating…'}
                  {valuation?.units_unpriced > 0 ? ` · ${valuation.units_unpriced} unpriced units` : ''}
                </span>
              </div>
            </div>

            <div className="grid grid--split" style={{ marginTop: 'var(--space-lg)' }}>
              <div className="panel">
                <div className="panel-head">
                  <h2 style={{ margin: 0, fontSize: 'var(--title-lg)' }}>Recent Orders</h2>
                  <button className="eyebrow link-u" onClick={() => setTab('orders')}>View all orders</button>
                </div>
                {orders.length === 0 ? <p className="t-body-sm muted">No orders recorded yet.</p> : (
                  <div className="ledger">
                    {orders.slice(0, 6).map((o) => (
                      <div className="ledger-row" key={o.id} style={{ gridTemplateColumns: '1fr 130px 110px' }}>
                        <span>
                          <span className="tabular">#{String(o.id).padStart(6, '0')}</span>
                          <span className="t-body-sm muted" style={{ display: 'block' }}>{o.customer_email || '—'} · {dateLabel(o.created_at)}</span>
                        </span>
                        <span><span className={`tag ${statusTone(o.status)}`}>{titleCase(o.status)}</span></span>
                        <span className="tabular right">{money(o.total, o.currency)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="panel">
                <div className="panel-head">
                  <h2 style={{ margin: 0, fontSize: 'var(--title-lg)' }}>Replenishment watch</h2>
                  <button className="eyebrow link-u" onClick={() => setTab('inventory')}>Open inventory</button>
                </div>
                {lowStock.length === 0 ? <p className="t-body-sm muted">Nothing is at or below its threshold.</p> : (
                  <div className="ledger">
                    {lowStock.slice(0, 6).map((p) => (
                      <div className="ledger-row" key={p.id} style={{ gridTemplateColumns: '1fr 90px 90px' }}>
                        <span>{p.name}</span>
                        <span className="tabular muted right">{p.stock} on hand</span>
                        <span className="tabular right">min {p.low_stock_threshold}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </>
        )}

        {tab === 'products' && (
          <>
            {/* Products Header Toolbar */}
            <div className="admin-toolbar-row">
              <div className="admin-filters-flex">
                <input
                  type="text"
                  className="admin-search-input"
                  placeholder="Search products by title or SKU..."
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                />
                <select
                  className="admin-filter-select"
                  value={productCatFilter}
                  onChange={(e) => setProductCatFilter(e.target.value)}
                >
                  <option value="">All Categories</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.slug || c.id}>{c.name}</option>
                  ))}
                </select>
                <select
                  className="admin-filter-select"
                  value={productStockFilter}
                  onChange={(e) => setProductStockFilter(e.target.value)}
                >
                  <option value="all">All Stock Levels</option>
                  <option value="in_stock">In Stock (&gt;0)</option>
                  <option value="low_stock">Low Stock (At Threshold)</option>
                  <option value="out_of_stock">Out of Stock (0)</option>
                </select>
                <select
                  className="admin-filter-select"
                  value={productStatusFilter}
                  onChange={(e) => setProductStatusFilter(e.target.value)}
                >
                  <option value="all">All Statuses</option>
                  <option value="active">Listed (Active)</option>
                  <option value="inactive">Archived (Unlisted)</option>
                </select>
              </div>

              <div>
                <button
                  className="btn-primary-action"
                  onClick={() => setIsAddProductOpen(true)}
                >
                  <span>+ Add New Product</span>
                </button>
              </div>
            </div>

            {/* Bulk Action Bar (Products) */}
            {selectedProductIds.length > 0 && (
              <div
                className="panel"
                style={{
                  marginBottom: 'var(--space-md)',
                  padding: '0.75rem 1rem',
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  gap: '0.75rem',
                  background: 'var(--saddle-wash, #f3ebe0)',
                  borderLeft: '4px solid var(--saddle, #7a5c32)',
                }}
              >
                <strong style={{ fontSize: '0.9rem' }}>{selectedProductIds.length} selected</strong>
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => setSelectedProductIds([])} disabled={bulkBusy}>
                  Clear
                </button>
                <span style={{ borderLeft: '1px solid #d6cbb8', height: '20px' }} />

                <button type="button" className="btn btn--outline btn--sm" onClick={() => runBulkProducts('activate')} disabled={bulkBusy}>
                  List Active
                </button>
                <button type="button" className="btn btn--outline btn--sm" onClick={() => runBulkProducts('archive')} disabled={bulkBusy}>
                  Archive
                </button>

                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  <select
                    className="admin-filter-select"
                    style={{ padding: '4px 8px', fontSize: '0.82rem' }}
                    value={bulkCatId}
                    onChange={(e) => setBulkCatId(e.target.value)}
                  >
                    <option value="">Set Category...</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn btn--outline btn--sm"
                    disabled={bulkBusy || !bulkCatId}
                    onClick={() => runBulkProducts('set_category', { category_id: Number(bulkCatId) })}
                  >
                    Apply
                  </button>
                </div>

                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  <select
                    className="admin-filter-select"
                    style={{ padding: '4px 6px', fontSize: '0.82rem' }}
                    value={bulkPriceMode}
                    onChange={(e) => setBulkPriceMode(e.target.value)}
                  >
                    <option value="percent">Price %</option>
                    <option value="fixed">Price +/-</option>
                    <option value="set">Set Price</option>
                  </select>
                  <input
                    type="number"
                    placeholder="e.g. 10 or -50"
                    value={bulkPriceVal}
                    onChange={(e) => setBulkPriceVal(e.target.value)}
                    style={{ width: '105px', padding: '4px 8px', fontSize: '0.82rem' }}
                  />
                  <button
                    type="button"
                    className="btn btn--outline btn--sm"
                    disabled={bulkBusy || bulkPriceVal === ''}
                    onClick={() => runBulkProducts('adjust_price', { mode: bulkPriceMode, value: Number(bulkPriceVal) })}
                  >
                    Apply
                  </button>
                </div>

                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  <input
                    type="number"
                    placeholder="Stock +/-"
                    value={bulkStockDelta}
                    onChange={(e) => setBulkStockDelta(e.target.value)}
                    style={{ width: '90px', padding: '4px 8px', fontSize: '0.82rem' }}
                  />
                  <button
                    type="button"
                    className="btn btn--outline btn--sm"
                    disabled={bulkBusy || !bulkStockDelta || Number(bulkStockDelta) === 0}
                    onClick={() => runBulkProducts('adjust_stock', { delta: Number(bulkStockDelta) })}
                  >
                    Adjust Stock
                  </button>
                </div>

                <button
                  type="button"
                  className="btn btn--outline btn--sm"
                  style={{ color: '#b33a3a', borderColor: '#b33a3a', marginLeft: 'auto' }}
                  disabled={bulkBusy}
                  onClick={() => runBulkProducts('delete')}
                >
                  Delete Selected
                </button>
              </div>
            )}

            {/* Products Table */}
            <div className="panel panel--flush">
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: '36px' }}>
                      <input
                        type="checkbox"
                        aria-label="Select all products"
                        checked={filteredProducts.length > 0 && filteredProducts.every((p) => selectedProductIds.includes(p.id))}
                        onChange={() => toggleSelectAllProducts(filteredProducts)}
                      />
                    </th>
                    <th>Product</th>
                    <th>SKU</th>
                    <th>Category</th>
                    <th className="num">Price / Unit</th>
                    <th className="num">Cost / Unit</th>
                    <th className="num">Stock Level</th>
                    <th>Visibility</th>
                    <th className="right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredProducts.map((p) => {
                    const stockNum = Number(p.stock || 0)
                    const threshold = Number(p.low_stock_threshold || 5)
                    return (
                      <tr key={p.id}>
                        <td>
                          <input
                            type="checkbox"
                            aria-label={`Select ${p.name}`}
                            checked={selectedProductIds.includes(p.id)}
                            onChange={() => toggleSelectProduct(p.id)}
                          />
                        </td>
                        <td>
                          <div className="product-cell-main">
                            {p.image_url ? (
                              <img src={p.image_url} alt="" className="product-cell-thumb" />
                            ) : (
                              <div className="product-cell-thumb" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '10px', color: '#999' }}>IMG</div>
                            )}
                            <div className="product-cell-meta">
                              <Link to={`/product/${p.slug}`} target="_blank" className="product-title-link">
                                {p.name}
                              </Link>
                              <span className="t-body-sm muted">ID #{p.id}</span>
                            </div>
                          </div>
                        </td>
                        <td>
                          <span className="sku-badge">{p.sku || '—'}</span>
                        </td>
                        <td className="muted">
                          {p.category_name || p.category || 'Unassigned'}
                        </td>
                        <td className="num tabular" style={{ fontWeight: 600 }}>
                          <div>{money(p.price, p.currency || 'PKR')}</div>
                          <div className="t-body-sm muted" style={{ fontSize: '0.75rem', fontWeight: 400 }}>per {formatUnit(p.unit)}</div>
                        </td>
                        <td className="num tabular muted">
                          {p.cost ? (
                            <>
                              <div>{money(p.cost, p.currency || 'PKR')}</div>
                              <div className="t-body-sm muted" style={{ fontSize: '0.75rem' }}>per {formatUnit(p.unit)}</div>
                            </>
                          ) : '—'}
                        </td>
                        <td className="num">
                          {stockNum <= 0 ? (
                            <span className="stock-pill stock-pill--out">Out of Stock (0 {formatUnit(p.unit)})</span>
                          ) : stockNum <= threshold ? (
                            <span className="stock-pill stock-pill--low">Low ({stockNum} {formatUnit(p.unit)})</span>
                          ) : (
                            <span className="stock-pill stock-pill--healthy">In Stock ({stockNum} {formatUnit(p.unit)})</span>
                          )}
                        </td>
                        <td>
                          {p.is_active ? (
                            <span className="tag tag--ok">Active</span>
                          ) : (
                            <span className="tag">Archived</span>
                          )}
                        </td>
                        <td className="right">
                          <div style={{ display: 'inline-flex', gap: '0.4rem' }}>
                            <button
                              className="btn-secondary-action"
                              title="Edit full product details"
                              onClick={() => setEditingProduct({ ...p })}
                            >
                              Edit
                            </button>
                            <button
                              className="btn-secondary-action"
                              title="Quick stock adjustment"
                              onClick={() => setQuickAdjustProduct({ ...p, delta: '', reason: 'manual_adjustment', note: '' })}
                            >
                              Stock
                            </button>
                            <button
                              className="btn-danger-action"
                              title="Delete or Archive Product"
                              onClick={() => setDeleteCandidate(p)}
                            >
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                  {filteredProducts.length === 0 && (
                    <tr>
                      <td colSpan={8} className="muted" style={{ textAlign: 'center', padding: '2rem' }}>
                        No products match your search or filters. Click &quot;+ Add New Product&quot; to create one!
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Catalogue Categories Panel */}
            <div className="panel" style={{ marginTop: 'var(--space-lg)' }}>
              <div className="panel-head">
                <h3 style={{ margin: 0, fontSize: 'var(--title-lg)' }}>Product Categories</h3>
                <span className="eyebrow">{categories.length} categories</span>
              </div>
              <form onSubmit={createCategory} className="row" style={{ gap: 'var(--space-sm)', marginBottom: 'var(--space-md)' }}>
                <input
                  className="input grow"
                  placeholder="New category name (e.g. Silk Ribbons, Tailor Chalks)"
                  value={form.catName || ''}
                  onChange={(e) => setForm((f) => ({ ...f, catName: e.target.value }))}
                />
                <button className="btn btn-sm" disabled={!form.catName?.trim()}>Add category</button>
              </form>
              <table className="data-table">
                <thead><tr><th>ID</th><th>Name</th><th>Slug</th><th className="num">Products Count</th><th className="right">Action</th></tr></thead>
                <tbody>
                  {categories.map((c) => (
                    <tr key={c.id}>
                      <td className="tabular muted">{c.id}</td>
                      <td style={{ fontWeight: 500 }}>{c.name}</td>
                      <td className="tabular muted">{c.slug}</td>
                      <td className="num">{c.product_count ?? '—'}</td>
                      <td className="right">
                        <button className="btn btn-sm btn--outline" onClick={() => deleteCategory(c.id, c.name)}>Delete</button>
                      </td>
                    </tr>
                  ))}
                  {categories.length === 0 && <tr><td colSpan={5} className="muted">No categories yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </>
        )}

        {tab === 'inventory' && (
          <>
            <div className="grid grid--split">
              <div className="panel">
                <div className="panel-head">
                  <h3 style={{ margin: 0, fontSize: 'var(--title-lg)' }}>Low Stock Watch</h3>
                  <span className="eyebrow">{lowStock.length} items low</span>
                </div>
                {lowStock.length === 0 ? <p className="t-body-sm muted">All products are adequately stocked.</p> : (
                  <table className="data-table">
                    <thead><tr><th>SKU</th><th>Product Name</th><th className="num">In Stock</th><th className="num">Min Alert</th></tr></thead>
                    <tbody>
                      {lowStock.map((p) => (
                        <tr key={p.id}>
                          <td className="tabular muted">{p.sku || '—'}</td>
                          <td>{p.name}</td>
                          <td className="num">{p.stock}</td>
                          <td className="num muted">{p.low_stock_threshold}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              <div className="panel">
                <div className="panel-head">
                  <h3 style={{ margin: 0, fontSize: 'var(--title-lg)' }}>Inventory Valuation</h3>
                  <span className="eyebrow">At unit cost</span>
                </div>
                {valuation ? (
                  <>
                    <p className="tabular" style={{ fontFamily: 'var(--serif)', fontSize: 'var(--headline-sm)', margin: 0 }}>
                      {money(valuation.total_value)}
                    </p>
                    <div className="spec-line"><span className="k">Total Products</span><span className="tabular">{valuation.product_count}</span></div>
                    <div className="spec-line"><span className="k">Unpriced units</span><span className="tabular">{valuation.units_unpriced ?? 0}</span></div>
                    <p className="field-help">Units without a cost set are excluded from the valuation.</p>
                  </>
                ) : <p className="t-body-sm muted">No valuation returned.</p>}
              </div>
            </div>

            <div className="panel" style={{ marginTop: 'var(--space-lg)' }}>
              <div className="panel-head">
                <h3 style={{ margin: 0, fontSize: 'var(--title-lg)' }}>Adjust Stock Levels</h3>
                <span className="eyebrow">Logged to audit trail</span>
              </div>
              <table className="data-table">
                <thead><tr><th>Product Name</th><th className="num">In Stock</th><th>Delta (+/-)</th><th>Reason</th><th>Note</th><th /></tr></thead>
                <tbody>
                  {products.map((p) => {
                    const a = adjust[p.id] || {}
                    return (
                      <tr key={p.id}>
                        <td>{p.name}</td>
                        <td className="num">{p.stock}</td>
                        <td>
                          <input
                            type="number"
                            value={a.delta ?? ''}
                            onChange={(e) => setAdjust((s) => ({ ...s, [p.id]: { ...a, delta: e.target.value } }))}
                            style={{ width: 90 }}
                            aria-label={`Delta for ${p.name}`}
                          />
                        </td>
                        <td>
                          <select
                            value={a.reason || 'manual_adjustment'}
                            onChange={(e) => setAdjust((s) => ({ ...s, [p.id]: { ...a, reason: e.target.value } }))}
                          >
                            {ADJUST_REASONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                          </select>
                        </td>
                        <td>
                          <input
                            value={a.note || ''}
                            onChange={(e) => setAdjust((s) => ({ ...s, [p.id]: { ...a, note: e.target.value } }))}
                            style={{ minWidth: 160 }}
                            placeholder="Cutting room note"
                          />
                        </td>
                        <td className="right"><button className="btn btn-sm" onClick={() => adjustStock(p)} disabled={!a.delta}>Apply</button></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <div className="panel" style={{ marginTop: 'var(--space-lg)' }}>
              <div className="panel-head">
                <h3 style={{ margin: 0, fontSize: 'var(--title-lg)' }}>Movement log</h3>
                <span className="eyebrow">Most recent first</span>
              </div>
              <table className="data-table">
                <thead><tr><th>Recorded</th><th>Notion</th><th className="num">Delta</th><th>Reason</th><th>Note</th></tr></thead>
                <tbody>
                  {movements.map((m) => (
                    <tr key={m.id}>
                      <td className="tabular muted">{dateLabel(m.created_at)}</td>
                      <td>{m.name}</td>
                      <td className="num" style={{ color: m.delta > 0 ? 'var(--moss)' : 'var(--madder)' }}>
                        {m.delta > 0 ? '+' : ''}{m.delta}
                      </td>
                      <td className="muted">{titleCase(m.reason)}</td>
                      <td className="muted">{m.note || '—'}</td>
                    </tr>
                  ))}
                  {movements.length === 0 && <tr><td colSpan={5} className="muted">No movements recorded.</td></tr>}
                </tbody>
              </table>
            </div>
          </>
        )}

        {tab === 'orders' && (
          <div className="panel">
            <div className="panel-head">
              <h2 style={{ margin: 0, fontSize: 'var(--title-lg)' }}>Fulfilment ledger</h2>
              <div className="toolbar">
                <label className="eyebrow" htmlFor="status-filter">State</label>
                <select id="status-filter" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                  <option value="">All states</option>
                  {STATUSES.map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}
                </select>
              </div>
            </div>

            {selectedOrderIds.length > 0 && (
              <div
                style={{
                  marginBottom: 'var(--space-md)',
                  padding: '0.65rem 1rem',
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  gap: '0.75rem',
                  background: 'var(--saddle-wash, #f3ebe0)',
                  borderLeft: '4px solid var(--saddle, #7a5c32)',
                }}
              >
                <strong style={{ fontSize: '0.9rem' }}>{selectedOrderIds.length} order(s) selected</strong>
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => setSelectedOrderIds([])} disabled={bulkBusy}>
                  Clear
                </button>
                <span style={{ borderLeft: '1px solid #d6cbb8', height: '20px' }} />
                <button type="button" className="btn btn--outline btn--sm" onClick={() => runBulkOrders('mark_paid')} disabled={bulkBusy}>
                  ✓ Mark Payment Paid
                </button>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  <select
                    value={bulkOrderStatus}
                    onChange={(e) => setBulkOrderStatus(e.target.value)}
                    style={{ padding: '4px 8px', fontSize: '0.82rem' }}
                  >
                    <option value="paid">Move to: Paid</option>
                    <option value="shipped">Move to: Shipped</option>
                    <option value="delivered">Move to: Delivered</option>
                    <option value="cancelled">Move to: Cancelled</option>
                  </select>
                  <button
                    type="button"
                    className="btn btn--outline btn--sm"
                    disabled={bulkBusy}
                    onClick={() => runBulkOrders('set_status', { status: bulkOrderStatus })}
                  >
                    Apply Status
                  </button>
                </div>
              </div>
            )}

            <table className="data-table">
              <thead>
                <tr>
                  <th style={{ width: '36px' }}>
                    <input
                      type="checkbox"
                      aria-label="Select all orders"
                      checked={orders.length > 0 && orders.every((o) => selectedOrderIds.includes(o.id))}
                      onChange={() => toggleSelectAllOrders(orders)}
                    />
                  </th>
                  <th>Order #</th><th>Date</th><th>Customer</th><th>Units</th>
                  <th className="num">Total</th><th>Payment</th><th>Status</th><th>Move to</th><th />
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.id}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Select order ${o.id}`}
                        checked={selectedOrderIds.includes(o.id)}
                        onChange={() => toggleSelectOrder(o.id)}
                      />
                    </td>
                    <td className="tabular">#{String(o.id).padStart(6, '0')}</td>
                    <td className="tabular muted">{dateLabel(o.created_at)}</td>
                    <td className="muted">{o.customer_email || '—'}</td>
                    <td className="tabular">{o.item_count}</td>
                    <td className="num">{money(o.total, o.currency)}</td>
                    <td>
                      <span style={{ fontSize: '0.85em', display: 'block', fontWeight: 600 }}>
                        {o.payment_method === 'bank_transfer' ? '🏦 Bank Transfer' : '💵 COD'}
                      </span>
                      <span className={`tag ${o.payment_status === 'paid' ? 'tag--ok' : 'tag--warning'}`} style={{ fontSize: '0.75em' }}>
                        {o.payment_status === 'paid' ? 'Paid' : 'Pending'}
                      </span>
                    </td>
                    <td><span className={`tag ${statusTone(o.status)}`}>{titleCase(o.status)}</span></td>
                    <td>
                      <select value="" onChange={(e) => e.target.value && setOrderStatus(o.id, e.target.value)}>
                        <option value="">change…</option>
                        {STATUSES.map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}
                      </select>
                    </td>
                    <td className="right">
                      <button className="eyebrow link-u" onClick={() => setOpenOrder(o.id)}>Open</button>
                    </td>
                  </tr>
                ))}
                {orders.length === 0 && <tr><td colSpan={9} className="muted">No consignments in this state.</td></tr>}
              </tbody>
            </table>

            {openOrder && orderDetail && !orderDetail.error && (
              <div style={{ marginTop: 'var(--space-lg)', borderTop: '1px solid var(--hairline)', paddingTop: 'var(--space-md)' }}>
                <div className="panel-head">
                  <h3 style={{ margin: 0, fontSize: 'var(--title-lg)' }}>Consignment #{String(orderDetail.id).padStart(6, '0')}</h3>
                  <button className="eyebrow link-u" onClick={() => setOpenOrder(null)}>Close record</button>
                </div>

                <div className="grid grid--split">
                  <div>
                    <span className="eyebrow">Items</span>
                    <div className="ledger">
                      {orderDetail.items?.map((item) => (
                        <div className="ledger-row" key={item.id || item.product_id} style={{ gridTemplateColumns: '1fr 100px 110px' }}>
                          <span>
                            <Link className="tabular" to={`/product/${item.slug}`}>{item.name}</Link>
                            <span className="t-body-sm muted" style={{ display: 'block' }}>{item.quantity} × {money(item.unit_price, orderDetail.currency)}</span>
                          </span>
                          <span className="tabular muted right">
                            {item.unit === 'metre' || item.unit === 'meter'
                              ? `${item.quantity} m cut`
                              : `${item.quantity} ${item.unit_label || 'units'}`}
                          </span>
                          <span className="tabular right">{money(item.line_total, orderDetail.currency)}</span>
                        </div>
                      ))}
                    </div>
                    <div className="totals" style={{ marginTop: 'var(--space-md)' }}>
                      <div className="totals-row"><span>Subtotal</span><span className="v">{money(orderDetail.subtotal, orderDetail.currency)}</span></div>
                      {Number(orderDetail.discount) > 0 && (
                        <div className="totals-row"><span>Privilege {orderDetail.coupon_code ? `(${orderDetail.coupon_code})` : ''}</span><span className="v neg">−{money(orderDetail.discount, orderDetail.currency)}</span></div>
                      )}
                      <div className="totals-row"><span>Carriage{orderDetail.shipping_method_name ? ` — ${orderDetail.shipping_method_name}` : ''}</span><span className="v">{money(orderDetail.shipping, orderDetail.currency)}</span></div>
                      <div className="totals-row"><span>Tax</span><span className="v">{money(orderDetail.tax, orderDetail.currency)}</span></div>
                      <div className="totals-row totals-row--total"><span>Total</span><span className="v">{money(orderDetail.total, orderDetail.currency)}</span></div>
                    </div>
                  </div>

                  <div>
                    {/* Payment Management Card */}
                    <div style={{ marginBottom: 'var(--space-md)', padding: '14px', background: '#fdfbf7', border: '1px solid #ebdcc4', borderRadius: '8px' }}>
                      <span className="eyebrow" style={{ color: 'var(--ochre, #b26a00)' }}>Payment Settlement</span>
                      <div style={{ marginTop: '6px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                        <div>
                          <strong style={{ fontSize: '1.05em' }}>
                            {orderDetail.payment_method === 'bank_transfer' ? '🏦 Direct Bank Transfer (IBFT)' : '💵 Cash on Delivery (COD)'}
                          </strong>
                          <div style={{ marginTop: '3px' }}>
                            <span className="muted t-body-xs">Payment Status: </span>
                            <span className={`tag ${orderDetail.payment_status === 'paid' ? 'tag--ok' : 'tag--warning'}`} style={{ fontWeight: 600 }}>
                              {orderDetail.payment_status === 'paid' ? 'Paid / Settled' : 'Payment Pending'}
                            </span>
                          </div>
                          {orderDetail.payment_reference && (
                            <div className="t-body-xs" style={{ marginTop: '4px' }}>
                              <span className="muted">Bank Trx / Ref: </span>
                              <code style={{ background: '#fff', padding: '2px 6px', borderRadius: '4px', border: '1px solid #ddd' }}>
                                {orderDetail.payment_reference}
                              </code>
                            </div>
                          )}
                        </div>
                        <div>
                          {orderDetail.payment_status !== 'paid' ? (
                            <button
                              type="button"
                              className="btn btn--sm"
                              style={{ background: 'var(--moss, #2e7d32)', color: '#fff', border: 'none', padding: '6px 12px' }}
                              onClick={() => handleUpdatePayment(orderDetail.id, 'paid')}
                            >
                              ✓ Confirm Payment Received
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn btn--outline btn--sm"
                              style={{ fontSize: '0.8em', padding: '4px 10px' }}
                              onClick={() => handleUpdatePayment(orderDetail.id, 'pending')}
                            >
                              Reset to Pending
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    <span className="eyebrow">Dispatch &amp; notes</span>
                    {orderDetail.shipping_address && (
                      <p className="t-body-sm" style={{ marginTop: 'var(--space-sm)' }}>
                        {orderDetail.shipping_address.full_name}<br />
                        {orderDetail.shipping_address.line1}<br />
                        {orderDetail.shipping_address.city} {orderDetail.shipping_address.postal_code} {orderDetail.shipping_address.country}
                      </p>
                    )}
                    {orderDetail.allowed_next?.length > 0 && (
                      <p className="t-body-sm muted">Permitted transitions: {orderDetail.allowed_next.join(' · ')}</p>
                    )}
                    <div style={{ marginTop: 'var(--space-md)' }}>
                      {(orderDetail.notes || []).map((n) => (
                        <div key={n.id} style={{ borderBottom: '1px solid var(--hairline)', padding: '0.5rem 0' }}>
                          <p className="eyebrow" style={{ margin: 0 }}>{n.author} · {dateLabel(n.created_at)} · {n.visibility}</p>
                          <p className="t-body-sm" style={{ margin: '0.2rem 0 0' }}>{n.body}</p>
                        </div>
                      ))}
                      {(orderDetail.notes || []).length === 0 && <p className="t-body-sm muted">No notes recorded.</p>}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'coupons' && (
          <div className="panel">
            <div className="panel-head">
              <h3 style={{ margin: 0, fontSize: 'var(--title-lg)' }}>Privilege codes</h3>
              <span className="eyebrow">{coupons.length} issued</span>
            </div>

            <form onSubmit={createCoupon} className="grid" style={{ gridTemplateColumns: 'repeat(5, minmax(0, 1fr))' }}>
              <div className="field" style={{ marginBottom: 0 }}>
                <label>Code</label>
                <input value={form.code || ''} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))} placeholder="GUILD25" />
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label>Type</label>
                <select value={form.type || 'fixed'} onChange={(e) => setForm((f) => ({ ...f, type: e.target.value }))}>
                  <option value="fixed">Fixed amount</option>
                  <option value="percent">Percent off</option>
                </select>
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label>Value</label>
                <input value={form.value || ''} onChange={(e) => setForm((f) => ({ ...f, value: e.target.value }))} placeholder={form.type === 'percent' ? '10' : '25.00'} />
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label>Minimum order</label>
                <input value={form.min || ''} onChange={(e) => setForm((f) => ({ ...f, min: e.target.value }))} />
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label>Max uses</label>
                <input type="number" min="1" value={form.maxUses || ''} onChange={(e) => setForm((f) => ({ ...f, maxUses: e.target.value }))} />
              </div>
            </form>
            <button className="btn btn-sm" style={{ marginTop: 'var(--space-lg)' }} disabled={!form.value} onClick={createCoupon}>Issue code</button>

            <table className="data-table" style={{ marginTop: 'var(--space-lg)' }}>
              <thead><tr><th>Code</th><th>Type</th><th className="num">Value</th><th className="num">Minimum</th><th className="num">Used</th><th>Expires</th><th>Active</th><th className="right">Action</th></tr></thead>
              <tbody>
                {coupons.map((c) => (
                  <tr key={c.id}>
                    <td className="tabular">{c.code}</td>
                    <td className="muted">{titleCase(c.type)}</td>
                    <td className="num">{c.type === 'percent' ? `${c.value}%` : money(c.value)}</td>
                    <td className="num muted">{Number(c.minimum_order) > 0 ? money(c.minimum_order) : '—'}</td>
                    <td className="num">{c.used_count ?? c.uses ?? 0}{c.max_uses ? ` / ${c.max_uses}` : ''}</td>
                    <td className="tabular muted">{c.expires_at ? dateLabel(c.expires_at) : '—'}</td>
                    <td>{c.is_active ? <span className="tag tag--ok">Active</span> : <span className="tag">Retired</span>}</td>
                    <td className="right">
                      <button className="btn btn-sm btn--outline" onClick={() => deleteCoupon(c.id, c.code)}>Delete</button>
                    </td>
                  </tr>
                ))}
                {coupons.length === 0 && <tr><td colSpan={8} className="muted">No privilege codes issued yet.</td></tr>}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'customers' && (
          <div className="panel">
            <div className="panel-head">
              <h3 style={{ margin: 0, fontSize: 'var(--title-lg)' }}>Client registry</h3>
              <span className="eyebrow">{customers.length} dossiers</span>
            </div>
            <table className="data-table">
              <thead><tr><th>#</th><th>Name</th><th>Email</th><th>Guild tier</th><th className="num">Orders</th><th className="num">Lifetime spend</th><th>Joined</th></tr></thead>
              <tbody>
                {customers.map((c) => (
                  <tr key={c.id}>
                    <td className="tabular muted">#{String(c.id).padStart(4, '0')}</td>
                    <td>{c.full_name}</td>
                    <td className="muted">{c.email}</td>
                    <td className="muted">{titleCase(c.role)}</td>
                    <td className="num">{c.order_count}</td>
                    <td className="num">{money(c.total_spent ?? c.lifetime_spend ?? 0)}</td>
                    <td className="tabular muted">{dateLabel(c.created_at)}</td>
                  </tr>
                ))}
                {customers.length === 0 && <tr><td colSpan={7} className="muted">No clients registered yet.</td></tr>}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'outbox' && (
          <>
            <div className="panel">
              <div className="panel-head">
                <h3 style={{ margin: 0, fontSize: 'var(--title-lg)' }}>Queued correspondence</h3>
                <span className="eyebrow">{outbox.length} messages</span>
              </div>
              <p className="t-body-sm muted">
                Mail is queued to the database rather than sent by this build, so every message is inspectable — select one to read
                its body.
              </p>
              <table className="data-table">
                <thead><tr><th>To</th><th>Subject</th><th>State</th><th>Queued</th><th /></tr></thead>
                <tbody>
                  {outbox.map((m) => (
                    <tr key={m.id}>
                      <td className="muted">{m.to_email}</td>
                      <td>{m.subject}</td>
                      <td><span className={`tag ${m.status === 'sent' ? 'tag--ok' : m.status === 'failed' ? 'tag--error' : ''}`}>{titleCase(m.status)}</span></td>
                      <td className="tabular muted">{dateLabel(m.queued_at)}</td>
                      <td className="right"><button className="eyebrow link-u" onClick={() => openMessage(m.id)}>Inspect</button></td>
                    </tr>
                  ))}
                  {outbox.length === 0 && <tr><td colSpan={5} className="muted">Nothing has been queued.</td></tr>}
                </tbody>
              </table>
            </div>

            {message && (
              <div className="panel" style={{ marginTop: 'var(--space-lg)' }}>
                <div className="panel-head">
                  <h3 style={{ margin: 0, fontSize: 'var(--title-lg)' }}>{message.subject}</h3>
                  <button className="eyebrow link-u" onClick={() => setMessage(null)}>Close message</button>
                </div>
                <div className="spec-line"><span className="k">To</span><span className="tabular">{message.to_email}</span></div>
                <div className="spec-line"><span className="k">State</span><span className="tabular">{titleCase(message.status)}</span></div>
                <div className="spec-line"><span className="k">Queued</span><span className="tabular">{dateLabel(message.queued_at)}</span></div>
                <div className="spec-line"><span className="k">Template</span><span className="tabular">{message.template || '—'}</span></div>
                <pre style={{
                  whiteSpace: 'pre-wrap',
                  fontFamily: 'var(--sans)',
                  fontSize: 'var(--body-sm)',
                  borderTop: '1px solid var(--hairline)',
                  marginTop: 'var(--space-md)',
                  paddingTop: 'var(--space-md)',
                }}>
                  {message.body || message.body_text || '(no body recorded)'}
                </pre>
              </div>
            )}
          </>
        )}

        {tab === 'cms' && (
          <>
            <div className="panel">
              <div className="panel-head">
                <h3 style={{ margin: 0, fontSize: 'var(--title-lg)' }}>Content dossiers</h3>
                <span className="eyebrow">Drafts stay invisible to the storefront</span>
              </div>
              <div className="row" style={{ gap: 'var(--space-sm)', marginBottom: 'var(--space-md)' }}>
                <input
                  className="input grow"
                  placeholder="New dossier title"
                  value={form.pageTitle || ''}
                  onChange={(e) => setForm((f) => ({ ...f, pageTitle: e.target.value }))}
                />
                <button className="btn btn-sm" disabled={!form.pageTitle?.trim()} onClick={createPage}>Create draft</button>
              </div>
              <table className="data-table">
                <thead><tr><th>#</th><th>Title</th><th>Slug</th><th>Status</th><th>Updated</th><th /></tr></thead>
                <tbody>
                  {cmsPages.map((p) => (
                    <tr key={p.id}>
                      <td className="tabular muted">{p.id}</td>
                      <td>
                        <input
                          value={p.title}
                          onChange={(e) => setCmsPages((ps) => ps.map((x) => (x.id === p.id ? { ...x, title: e.target.value } : x)))}
                          style={{ minWidth: 220 }}
                        />
                      </td>
                      <td><Link className="link-u" to={`/page/${p.slug}`}>{p.slug}</Link></td>
                      <td>
                        <select
                          value={p.status}
                          onChange={(e) => setCmsPages((ps) => ps.map((x) => (x.id === p.id ? { ...x, status: e.target.value } : x)))}
                        >
                          <option value="draft">Draft</option>
                          <option value="published">Published</option>
                        </select>
                      </td>
                      <td className="tabular muted">{dateLabel(p.updated_at)}</td>
                      <td className="right">
                        <button className="btn btn-sm" onClick={() => savePage(p)}>Save</button>
                        <button className="btn btn-sm btn--outline" style={{ marginLeft: 'var(--space-xs)' }} onClick={() => deletePage(p.id, p.title)}>Delete</button>
                      </td>
                    </tr>
                  ))}
                  {cmsPages.length === 0 && <tr><td colSpan={6} className="muted">No dossiers yet.</td></tr>}
                </tbody>
              </table>
            </div>

            <div className="panel" style={{ marginTop: 'var(--space-lg)' }}>
              <div className="panel-head">
                <h3 style={{ margin: 0, fontSize: 'var(--title-lg)' }}>Storefront copy</h3>
                <span className="eyebrow">{Object.keys(settingsDraft).length} keys</span>
              </div>
              {Object.keys(settingsDraft).length === 0 ? (
                <p className="t-body-sm muted">No settings returned — run migration 019 (or the seeder) to populate the house copy.</p>
              ) : (
                <div className="grid grid--2">
                  {Object.entries(settingsDraft).map(([key, value]) => (
                    <div className="field" key={key} style={{ marginBottom: 0 }}>
                      <label htmlFor={`s-${key}`}>{key}</label>
                      <input id={`s-${key}`} value={value} onChange={(e) => setSettingsDraft((s) => ({ ...s, [key]: e.target.value }))} />
                    </div>
                  ))}
                </div>
              )}
              <button className="btn btn-sm" style={{ marginTop: 'var(--space-lg)' }} onClick={saveSettings}>Save copy</button>
            </div>
          </>
        )}
      </div>

      {/* ================= MODAL: ADD PRODUCT ================= */}
      {isAddProductOpen && (
        <div className="modal-overlay" onClick={() => setIsAddProductOpen(false)}>
          <div className="modal-container" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header-bar">
              <h2>+ Add New Product to Catalog</h2>
              <button className="modal-close-button" onClick={() => setIsAddProductOpen(false)}>✕</button>
            </div>
            <form onSubmit={handleCreateProduct}>
              <div className="modal-body-scroll">
                <div className="field">
                  <label>Product Title / Name *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Japanese Carbon Steel Tailor Shears 10in"
                    value={newProduct.name}
                    onChange={(e) => setNewProduct({ ...newProduct, name: e.target.value })}
                  />
                </div>

                <div className="form-grid-2">
                  <div className="field">
                    <label>Category / Chapter</label>
                    <select
                      value={newProduct.category_id}
                      onChange={(e) => setNewProduct({ ...newProduct, category_id: e.target.value })}
                    >
                      <option value="">Select Category...</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>SKU (Stock Keeping Unit)</label>
                    <input
                      type="text"
                      placeholder="Leave blank to auto-generate"
                      value={newProduct.sku}
                      onChange={(e) => setNewProduct({ ...newProduct, sku: e.target.value })}
                    />
                  </div>
                </div>

                <div className="form-grid-2">
                  <div className="field">
                    <label>Currency *</label>
                    <select
                      value={newProduct.currency || 'PKR'}
                      onChange={(e) => setNewProduct({ ...newProduct, currency: e.target.value })}
                    >
                      {currencies.length > 0 ? (
                        currencies.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.code} ({c.symbol}) — {c.name || c.code}
                          </option>
                        ))
                      ) : (
                        <>
                          <option value="PKR">PKR (₨) — Pakistani Rupee</option>
                          <option value="USD">USD ($) — US Dollar</option>
                          <option value="EUR">EUR (€) — Euro</option>
                          <option value="GBP">GBP (£) — British Pound</option>
                          <option value="AED">AED (AED) — UAE Dirham</option>
                          <option value="SAR">SAR (SAR) — Saudi Riyal</option>
                        </>
                      )}
                    </select>
                  </div>
                  <div className="field">
                    <label>Unit of Measure *</label>
                    <select
                      value={newProduct.unit || 'piece'}
                      onChange={(e) => setNewProduct({ ...newProduct, unit: e.target.value })}
                    >
                      {Object.entries(UNIT_LABELS).map(([val, label]) => (
                        <option key={val} value={val}>{label}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="form-grid-3">
                  <div className="field">
                    <label>Selling Price ({newProduct.currency || 'PKR'}) *</label>
                    <input
                      type="number"
                      step="0.01"
                      required
                      placeholder="29.99"
                      value={newProduct.price}
                      onChange={(e) => setNewProduct({ ...newProduct, price: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label>Unit Cost ({newProduct.currency || 'PKR'})</label>
                    <input
                      type="number"
                      step="0.01"
                      placeholder="14.50"
                      value={newProduct.cost}
                      onChange={(e) => setNewProduct({ ...newProduct, cost: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label>Initial Stock ({formatUnit(newProduct.unit)})</label>
                    <input
                      type="number"
                      min="0"
                      value={newProduct.stock}
                      onChange={(e) => setNewProduct({ ...newProduct, stock: e.target.value })}
                    />
                  </div>
                </div>

                <div className="form-grid-2">
                  <div className="field">
                    <label>Low Stock Alert Min Threshold</label>
                    <input
                      type="number"
                      min="0"
                      value={newProduct.low_stock_threshold}
                      onChange={(e) => setNewProduct({ ...newProduct, low_stock_threshold: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label>Visibility</label>
                    <select
                      value={newProduct.is_active ? '1' : '0'}
                      onChange={(e) => setNewProduct({ ...newProduct, is_active: e.target.value === '1' })}
                    >
                      <option value="1">Listed (Visible on Store)</option>
                      <option value="0">Archived (Hidden / Draft)</option>
                    </select>
                  </div>
                </div>

                <div className="field">
                  <label>Product Image</label>
                  <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginBottom: '0.5rem', flexWrap: 'wrap' }}>
                    <label className="btn btn--outline btn--sm" style={{ cursor: 'pointer', margin: 0 }}>
                      {uploadingImage ? 'Uploading...' : '📁 Upload from Device'}
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        disabled={uploadingImage}
                        style={{ display: 'none' }}
                        onChange={(e) => {
                          handleImageUpload(e.target.files, 'new')
                          e.target.value = ''
                        }}
                      />
                    </label>
                    <span className="field-help" style={{ margin: 0 }}>or paste an image URL below (JPG, PNG, WebP, GIF, max 5MB)</span>
                  </div>
                  <input
                    type="text"
                    placeholder="https://... or /wp-content/uploads/products/..."
                    value={newProduct.image_url}
                    onChange={(e) => setNewProduct({ ...newProduct, image_url: e.target.value })}
                  />
                  {newProduct.image_url && (
                    <div style={{ marginTop: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                      <img
                        src={newProduct.image_url}
                        alt="Preview"
                        style={{ width: '48px', height: '48px', objectFit: 'cover', border: '1px solid #ddd', borderRadius: '4px' }}
                        onError={(e) => { e.target.style.display = 'none' }}
                      />
                      <span className="field-help">Image preview</span>
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={() => setNewProduct({ ...newProduct, image_url: '' })}
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>

                <div className="field">
                  <label>Product Description</label>
                  <textarea
                    rows={3}
                    placeholder="Detailed craft specifications, materials, blade hardness, origin..."
                    value={newProduct.description}
                    onChange={(e) => setNewProduct({ ...newProduct, description: e.target.value })}
                  />
                </div>
              </div>
              <div className="modal-footer-bar">
                <button type="button" className="btn-secondary-action" onClick={() => setIsAddProductOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn-primary-action" disabled={productLoading}>
                  {productLoading ? 'Creating Product...' : 'Create Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: EDIT PRODUCT ================= */}
      {editingProduct && (
        <div className="modal-overlay" onClick={() => setEditingProduct(null)}>
          <div className="modal-container" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header-bar">
              <h2>Edit Product: #{editingProduct.id} — {editingProduct.name}</h2>
              <button className="modal-close-button" onClick={() => setEditingProduct(null)}>✕</button>
            </div>
            <form onSubmit={handleUpdateProduct}>
              <div className="modal-body-scroll">
                <div className="field">
                  <label>Product Title / Name *</label>
                  <input
                    type="text"
                    required
                    value={editingProduct.name || ''}
                    onChange={(e) => setEditingProduct({ ...editingProduct, name: e.target.value })}
                  />
                </div>

                <div className="form-grid-2">
                  <div className="field">
                    <label>Category / Chapter</label>
                    <select
                      value={editingProduct.category_id || ''}
                      onChange={(e) => setEditingProduct({ ...editingProduct, category_id: e.target.value })}
                    >
                      <option value="">Select Category...</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>SKU (Stock Keeping Unit)</label>
                    <input
                      type="text"
                      value={editingProduct.sku || ''}
                      onChange={(e) => setEditingProduct({ ...editingProduct, sku: e.target.value })}
                    />
                  </div>
                </div>

                <div className="form-grid-2">
                  <div className="field">
                    <label>Currency *</label>
                    <select
                      value={editingProduct.currency || 'PKR'}
                      onChange={(e) => setEditingProduct({ ...editingProduct, currency: e.target.value })}
                    >
                      {currencies.length > 0 ? (
                        currencies.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.code} ({c.symbol}) — {c.name || c.code}
                          </option>
                        ))
                      ) : (
                        <>
                          <option value="PKR">PKR (₨) — Pakistani Rupee</option>
                          <option value="USD">USD ($) — US Dollar</option>
                          <option value="EUR">EUR (€) — Euro</option>
                          <option value="GBP">GBP (£) — British Pound</option>
                          <option value="AED">AED (AED) — UAE Dirham</option>
                          <option value="SAR">SAR (SAR) — Saudi Riyal</option>
                        </>
                      )}
                    </select>
                  </div>
                  <div className="field">
                    <label>Unit of Measure *</label>
                    <select
                      value={editingProduct.unit || 'piece'}
                      onChange={(e) => setEditingProduct({ ...editingProduct, unit: e.target.value })}
                    >
                      {Object.entries(UNIT_LABELS).map(([val, label]) => (
                        <option key={val} value={val}>{label}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="form-grid-3">
                  <div className="field">
                    <label>Selling Price ({editingProduct.currency || 'PKR'}) *</label>
                    <input
                      type="number"
                      step="0.01"
                      required
                      value={editingProduct.price || ''}
                      onChange={(e) => setEditingProduct({ ...editingProduct, price: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label>Unit Cost ({editingProduct.currency || 'PKR'})</label>
                    <input
                      type="number"
                      step="0.01"
                      value={editingProduct.cost ?? ''}
                      onChange={(e) => setEditingProduct({ ...editingProduct, cost: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label>Current Stock ({formatUnit(editingProduct.unit)})</label>
                    <input
                      type="number"
                      min="0"
                      value={editingProduct.stock ?? ''}
                      onChange={(e) => setEditingProduct({ ...editingProduct, stock: e.target.value })}
                    />
                  </div>
                </div>

                <div className="form-grid-2">
                  <div className="field">
                    <label>Low Stock Alert Threshold</label>
                    <input
                      type="number"
                      min="0"
                      value={editingProduct.low_stock_threshold ?? 5}
                      onChange={(e) => setEditingProduct({ ...editingProduct, low_stock_threshold: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label>Visibility</label>
                    <select
                      value={editingProduct.is_active ? '1' : '0'}
                      onChange={(e) => setEditingProduct({ ...editingProduct, is_active: e.target.value === '1' })}
                    >
                      <option value="1">Listed (Visible on Store)</option>
                      <option value="0">Archived (Hidden / Draft)</option>
                    </select>
                  </div>
                </div>

                <div className="field">
                  <label>Product Image</label>
                  <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginBottom: '0.5rem', flexWrap: 'wrap' }}>
                    <label className="btn btn--outline btn--sm" style={{ cursor: 'pointer', margin: 0 }}>
                      {uploadingImage ? 'Uploading...' : '📁 Upload from Device'}
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        disabled={uploadingImage}
                        style={{ display: 'none' }}
                        onChange={(e) => {
                          handleImageUpload(e.target.files, 'edit')
                          e.target.value = ''
                        }}
                      />
                    </label>
                    <span className="field-help" style={{ margin: 0 }}>or paste an image URL below (JPG, PNG, WebP, GIF, max 5MB)</span>
                  </div>
                  <input
                    type="text"
                    placeholder="https://... or /wp-content/uploads/products/..."
                    value={editingProduct.image_url || ''}
                    onChange={(e) => setEditingProduct({ ...editingProduct, image_url: e.target.value })}
                  />
                  {editingProduct.image_url && (
                    <div style={{ marginTop: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                      <img
                        src={editingProduct.image_url}
                        alt="Preview"
                        style={{ width: '48px', height: '48px', objectFit: 'cover', border: '1px solid #ddd', borderRadius: '4px' }}
                      />
                      <span className="field-help">Image preview</span>
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={() => setEditingProduct({ ...editingProduct, image_url: '' })}
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>

                <div className="field">
                  <label>Product Description</label>
                  <textarea
                    rows={4}
                    value={editingProduct.description || ''}
                    onChange={(e) => setEditingProduct({ ...editingProduct, description: e.target.value })}
                  />
                </div>
              </div>
              <div className="modal-footer-bar">
                <button type="button" className="btn-secondary-action" onClick={() => setEditingProduct(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn-primary-action" disabled={productLoading}>
                  {productLoading ? 'Saving Changes...' : 'Save Product Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: QUICK ADJUST STOCK ================= */}
      {quickAdjustProduct && (
        <div className="modal-overlay" onClick={() => setQuickAdjustProduct(null)}>
          <div className="modal-container" style={{ maxWidth: '480px' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header-bar">
              <h2>Adjust Inventory: {quickAdjustProduct.name}</h2>
              <button className="modal-close-button" onClick={() => setQuickAdjustProduct(null)}>✕</button>
            </div>
            <form onSubmit={handleQuickAdjustStock}>
              <div className="modal-body-scroll">
                <p className="t-body-sm muted">
                  Current on-hand stock: <strong>{quickAdjustProduct.stock} {formatUnit(quickAdjustProduct.unit)}</strong>. Every adjustment is locked under row concurrency and recorded in the audit stock ledger.
                </p>
                <div className="field">
                  <label>Quantity Delta (e.g. +10 for Restock, -3 for Damaged/Shrinkage) *</label>
                  <input
                    type="number"
                    required
                    placeholder="+10 or -5"
                    value={quickAdjustProduct.delta || ''}
                    onChange={(e) => setQuickAdjustProduct({ ...quickAdjustProduct, delta: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Adjustment Reason</label>
                  <select
                    value={quickAdjustProduct.reason || 'manual_adjustment'}
                    onChange={(e) => setQuickAdjustProduct({ ...quickAdjustProduct, reason: e.target.value })}
                  >
                    {ADJUST_REASONS.map(([val, label]) => (
                      <option key={val} value={val}>{label}</option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label>Audit Log Note</label>
                  <input
                    type="text"
                    placeholder="e.g. Received shipment from warehouse / physical cycle count"
                    value={quickAdjustProduct.note || ''}
                    onChange={(e) => setQuickAdjustProduct({ ...quickAdjustProduct, note: e.target.value })}
                  />
                </div>
              </div>
              <div className="modal-footer-bar">
                <button type="button" className="btn-secondary-action" onClick={() => setQuickAdjustProduct(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn-primary-action" disabled={!quickAdjustProduct.delta || productLoading}>
                  {productLoading ? 'Recording...' : 'Record Adjustment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: DELETE CONFIRMATION ================= */}
      {deleteCandidate && (
        <div className="modal-overlay" onClick={() => setDeleteCandidate(null)}>
          <div className="modal-container" style={{ maxWidth: '440px' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header-bar" style={{ background: 'var(--madder-wash)' }}>
              <h2 style={{ color: 'var(--madder)' }}>Confirm Product Removal</h2>
              <button className="modal-close-button" onClick={() => setDeleteCandidate(null)}>✕</button>
            </div>
            <div className="modal-body-scroll">
              <p>
                Are you sure you want to remove <strong>{deleteCandidate.name}</strong> (SKU: {deleteCandidate.sku})?
              </p>
              <p className="t-body-sm muted">
                If this product is referenced in customer order history, the database will safely archive and unlist it so financial ledger records remain intact. If it has never been purchased, it will be permanently deleted.
              </p>
            </div>
            <div className="modal-footer-bar">
              <button type="button" className="btn-secondary-action" onClick={() => setDeleteCandidate(null)}>
                Cancel
              </button>
              <button type="button" className="btn-danger-action" onClick={handleDeleteProduct} disabled={productLoading}>
                {productLoading ? 'Processing...' : 'Yes, Remove Product'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
