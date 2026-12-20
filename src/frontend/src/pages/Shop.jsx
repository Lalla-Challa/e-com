import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api } from '../services/api.js'
import { ClothCard } from '../components/ClothCard.jsx'
import { fabricFacts, money } from '../lib/format.js'

const PER_PAGE = 9

/**
 * The notions store. Filters are server-side (?category, ?q, ?sort, min/max
 * price, in_stock) so paging through the catalogue never disagrees with the
 * header count; the two view modes are the only local state.
 */
export function Shop() {
  const [params, setParams] = useSearchParams()
  const [categories, setCategories] = useState([])
  const [settings, setSettings] = useState({})
  const [result, setResult] = useState({ products: [], meta: { total: 0, page: 1 } })
  const [loading, setLoading] = useState(true)
  const [view, setView] = useState('grid')
  const searchRef = useRef(null)

  const page = Math.max(1, Number(params.get('page') || 1))
  const filters = {
    category: params.get('category') || '',
    q: params.get('q') || '',
    sort: params.get('sort') || '-created_at',
    min_price: params.get('min_price') || '',
    max_price: params.get('max_price') || '',
    in_stock: params.get('in_stock') || '',
  }

  useEffect(() => {
    api.get('/categories').then(({ data }) => setCategories(data.categories || [])).catch(() => {})
    api.get('/settings').then(({ data }) => setSettings(data.settings || {})).catch(() => {})
  }, [])

  useEffect(() => {
    if (params.get('focus') === 'search' && searchRef.current) {
      searchRef.current.focus()
      window.setTimeout(() => searchRef.current?.scrollIntoView({ block: 'center' }), 60)
    }
  }, [params])

  useEffect(() => {
    setLoading(true)
    const qs = new URLSearchParams()
    Object.entries(filters).forEach(([key, value]) => { if (value !== '') qs.set(key, value) })
    qs.set('page', String(page))
    qs.set('per_page', String(PER_PAGE))
    api.get(`/products?${qs}`)
      .then(({ data, meta }) => setResult({ products: data.products || [], meta: meta || { total: 0 } }))
      .catch(() => setResult({ products: [], meta: { total: 0 } }))
      .finally(() => setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params])

  const update = (key, value) => {
    const next = new URLSearchParams(params)
    if (value === '') next.delete(key)
    else next.set(key, value)
    if (key !== 'page') next.delete('page')
    next.delete('focus')
    setParams(next)
  }

  const clearAll = () => setParams(new URLSearchParams())
  const activeCategory = categories.find((c) => c.slug === filters.category)
  const totalPages = Math.max(1, Math.ceil((result.meta.total || 0) / PER_PAGE))
  const activeCount = ['category', 'q', 'min_price', 'max_price', 'in_stock'].filter((k) => filters[k] !== '').length

  const heading = activeCategory
    ? activeCategory.name
    : (settings['shop.heading'] || 'Threads, Elastic, Needles & More')

  return (
    <>
      <div className="wrap">
        <nav className="breadcrumb" aria-label="Breadcrumb">
          <Link to="/">House</Link>
          <span className="sep">/</span>
          <Link to="/shop">Catalogue</Link>
          {activeCategory && (
            <>
              <span className="sep">/</span>
              <span aria-current="page">{activeCategory.name}</span>
            </>
          )}
        </nav>

        <div className="section-head">
          <div>
            <h1>{heading === 'All Notions' ? 'Browse Catalog' : heading}</h1>
            <p className="t-body-lg muted" style={{ marginTop: 'var(--space-sm)', maxWidth: '62ch' }}>
              {settings['shop.intro'] || 'Quality sewing threads, elastics, buttons, needles and tailor tools — sold by the metre, piece, pack and spool.'}
            </p>
          </div>
          <div className="right">
            <p className="eyebrow">{result.meta.total || 0} products available</p>
            <p className="eyebrow">Buttonwalay Store</p>
          </div>
        </div>

        <div className="grid grid--sidebar">
          <aside className="filters">
            <div className="field">
              <label htmlFor="q">Search Products</label>
              <input
                id="q"
                ref={searchRef}
                value={filters.q}
                onChange={(e) => update('q', e.target.value)}
                placeholder="thread, elastic, shears…"
              />
            </div>

            <div className="filter-group">
              <h4>Category</h4>
              <div className="stack-sm">
                <button
                  className={`chip${filters.category === '' ? ' is-active' : ''}`}
                  onClick={() => update('category', '')}
                >
                  All Products ({result.meta.total || 0})
                </button>
                {categories.map((c) => (
                  <button
                    key={c.slug}
                    className={`chip${filters.category === c.slug ? ' is-active' : ''}`}
                    onClick={() => update('category', c.slug)}
                  >
                    {c.name} ({c.product_count})
                  </button>
                ))}
              </div>
            </div>

            <div className="filter-group">
              <h4>Price Range (PKR)</h4>
              <div className="row" style={{ gap: 'var(--space-sm)' }}>
                <div className="field grow" style={{ marginBottom: 0 }}>
                  <label htmlFor="min_price">From</label>
                  <input
                    id="min_price"
                    type="number"
                    min="0"
                    value={filters.min_price}
                    onChange={(e) => update('min_price', e.target.value)}
                  />
                </div>
                <div className="field grow" style={{ marginBottom: 0 }}>
                  <label htmlFor="max_price">To</label>
                  <input
                    id="max_price"
                    type="number"
                    min="0"
                    value={filters.max_price}
                    onChange={(e) => update('max_price', e.target.value)}
                  />
                </div>
              </div>
            </div>

            <div className="filter-group">
              <h4>Availability</h4>
              <label className="checkline">
                <input
                  type="checkbox"
                  checked={filters.in_stock === '1'}
                  onChange={(e) => update('in_stock', e.target.checked ? '1' : '')}
                />
                In stock only — ready for dispatch
              </label>
            </div>

            <div className="filter-group">
              <h4>Sort</h4>
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="sort" className="visually-hidden">Sort</label>
                <select id="sort" value={filters.sort} onChange={(e) => update('sort', e.target.value)}>
                  <option value="-created_at">Newest arrivals</option>
                  <option value="created_at">Archive order</option>
                  <option value="price">Price, ascending</option>
                  <option value="-price">Price, descending</option>
                  <option value="name">Alphabetical</option>
                </select>
              </div>
            </div>

            {activeCount > 0 && (
              <div className="filter-group">
                <h4>Active criteria</h4>
                <div className="chip-row">
                  {filters.category && <button className="chip is-active" onClick={() => update('category', '')}>{activeCategory?.name || filters.category} ✕</button>}
                  {filters.q && <button className="chip is-active" onClick={() => update('q', '')}>“{filters.q}” ✕</button>}
                  {filters.min_price && <button className="chip is-active" onClick={() => update('min_price', '')}>from {money(filters.min_price)} ✕</button>}
                  {filters.max_price && <button className="chip is-active" onClick={() => update('max_price', '')}>to {money(filters.max_price)} ✕</button>}
                  {filters.in_stock && <button className="chip is-active" onClick={() => update('in_stock', '')}>In stock ✕</button>}
                </div>
                <button className="link-u t-body-sm" style={{ marginTop: 'var(--space-md)' }} onClick={clearAll}>Reset filters</button>
              </div>
            )}
          </aside>

          <section>
            <div className="row row--between" style={{ paddingBottom: 'var(--space-sm)', borderBottom: '1px solid var(--hairline)', marginBottom: 'var(--space-lg)' }}>
              <span className="eyebrow">
                {loading ? 'Loading products…' : `Showing ${result.products.length} of ${result.meta.total || 0} products`}
              </span>
              <div className="row" style={{ gap: '0.25rem' }}>
                <button
                  className={`chip${view === 'grid' ? ' is-active' : ''}`}
                  onClick={() => setView('grid')}
                  aria-pressed={view === 'grid'}
                >
                  Grid
                </button>
                <button
                  className={`chip${view === 'ledger' ? ' is-active' : ''}`}
                  onClick={() => setView('ledger')}
                  aria-pressed={view === 'ledger'}
                >
                  List
                </button>
              </div>
            </div>

            {loading ? (
              <p className="muted t-body-sm">Loading products…</p>
            ) : result.products.length === 0 ? (
              <p className="empty">No products match your search or filter.</p>
            ) : view === 'grid' ? (
              <div className="cloth-grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
                {result.products.map((p) => <ClothCard key={p.id} product={p} showDescription />)}
              </div>
            ) : (
              <div className="ledger">
                {result.products.map((p) => (
                  <Link key={p.id} to={`/product/${p.slug}`} className="ledger-row" style={{ gridTemplateColumns: '1fr 220px 160px 120px' }}>
                    <span>
                      <span className="eyebrow">{p.specs?.maker || p.specs?.origin || 'Sewing Materials'}</span>
                      <span className="t-title serif" style={{ display: 'block' }}>{p.name}</span>
                      <span className="t-body-sm muted">{fabricFacts(p.specs)}</span>
                    </span>
                    <span className="t-body-sm muted">{p.specs?.composition || '—'}</span>
                    <span className="tabular muted">{p.specs?.ref || '—'}</span>
                    <span className="tabular right">
                      {money(p.price, p.currency)}
                      {p.specs?.unit_label ? ` / ${p.specs.unit_label}` : ''}
                    </span>
                  </Link>
                ))}
              </div>
            )}

            {totalPages > 1 && (
              <div className="pagination">
                <button className="page-btn" disabled={page <= 1} onClick={() => update('page', String(page - 1))}>←</button>
                {Array.from({ length: totalPages }, (_, i) => i + 1).map((n) => (
                  <button
                    key={n}
                    className={`page-btn${n === page ? ' is-active' : ''}`}
                    onClick={() => update('page', String(n))}
                  >
                    {n}
                  </button>
                ))}
                <button className="page-btn" disabled={page >= totalPages} onClick={() => update('page', String(page + 1))}>→</button>
              </div>
            )}

            <div className="discipline-grid" style={{ marginTop: 'var(--space-xl)', borderTop: '1px solid var(--hairline)' }}>
              <div className="discipline">
                <p className="eyebrow">Accurate Measurement</p>
                <h3>Cut to the Metre</h3>
                <p>Elastic, lace, and ribbons are measured accurately and carefully rolled so they arrive without wrinkles.</p>
              </div>
              <div className="discipline">
                <p className="eyebrow">Durable Tools</p>
                <h3>Built to Last</h3>
                <p>Sharp tailor shears, scissors, and steel cutters designed for clean fabric cutting and daily sewing work.</p>
              </div>
              <div className="discipline">
                <p className="eyebrow">Easy Ordering</p>
                <h3>Reorder in One Click</h3>
                <p>Registered customers keep full order history for fast re-ordering of staple threads, elastics and needle sizes.</p>
              </div>
            </div>
          </section>
        </div>
      </div>
    </>
  )
}
