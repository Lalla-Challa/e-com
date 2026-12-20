import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../services/api.js'
import { useCart, useAuth } from '../stores/store.js'
import { ClothCard } from '../components/ClothCard.jsx'
import { dateLabel, money, specRows, stars } from '../lib/format.js'

/**
 * Notion detail: framed plate with view switching, the technical dossier from
 * products.metadata, a cut panel that prices in metres, and the maker
 * appraisal ledger (approved reviews only).
 *
 * The line total is the only arithmetic done here, and it is the same
 * unit_price × quantity the cart will persist server-side.
 */
const PROJECTS = [
  { label: 'Waistband run', metres: 1.0 },
  { label: 'Full trim run', metres: 2.5 },
]

export function Product() {
  const { slug } = useParams()
  const [product, setProduct] = useState(null)
  const [summary, setSummary] = useState({ count: 0, average: 0 })
  const [reviews, setReviews] = useState([])
  const [related, setRelated] = useState([])
  const [view, setView] = useState(0)
  const [selectedVariant, setSelectedVariant] = useState(null)
  const [mixMode, setMixMode] = useState('seller')
  const [mixCounts, setMixCounts] = useState({})
  const [metres, setMetres] = useState(1)
  const [status, setStatus] = useState(null)
  const [busy, setBusy] = useState(false)
  const add = useCart((s) => s.add)
  const user = useAuth((s) => s.user)
  const specs = product?.specs || {}
  const dossier = specs.dossier || {}
  const unit = specs.unit_label || 'unit'
  const price = Number(product?.price || 0) + Number(selectedVariant?.price_adjustment || 0)

  useEffect(() => {
    setProduct(null)
    setSelectedVariant(null)
    setRelated([])
    setStatus(null)
    setView(0)
    setMetres(1)
    api.get(`/products?slug=${slug}`)
      .then(({ data }) => {
        setProduct(data.product)
        if (data.product?.variants?.length > 0) {
          setSelectedVariant(data.product.variants[0])
        }
        const cm = data.product?.specs?.custom_mix
        if (cm?.colors?.length) {
          const init = {}
          cm.colors.forEach((c) => { init[c] = 0 })
          setMixCounts(init)
          setMixMode('seller')
        }
        setSummary(data.reviews_summary ?? { count: 0, average: 0 })
      })
      .catch(() => setProduct(false))
    api.get(`/reviews?product=${slug}`)
      .then(({ data }) => setReviews(data.reviews ?? []))
      .catch(() => setReviews([]))
  }, [slug])

  useEffect(() => {
    if (!product?.category?.slug) return
    api.get(`/products?category=${product.category.slug}&per_page=4`)
      .then(({ data }) => setRelated((data.products || []).filter((p) => p.slug !== product.slug).slice(0, 3)))
      .catch(() => setRelated([]))
  }, [product])

  const lineTotal = useMemo(() => (price * metres).toFixed(2), [price, metres])

  if (product === null) return <div className="wrap"><p className="muted">Loading product details…</p></div>
  if (product === false) {
    return (
      <div className="wrap">
        <h1>Product not found</h1>
        <p className="muted">This product could not be found or is no longer available in the store.</p>
        <Link className="btn" to="/shop">Back to Catalog</Link>
      </div>
    )
  }

  const variants = product.variants || []
  const outOfStock = product.stock === 0
  const isContinuous = ['metre', 'meter', 'kilo', 'kilogram', 'yard'].includes(String(specs.unit || product.unit || '').toLowerCase())
  const step = isContinuous ? 0.5 : 1
  const maxMetres = outOfStock ? step : Math.max(step, product.stock)
  const rawViews = [
    product.image_url,
    ...(Array.isArray(specs.gallery) ? specs.gallery : []),
    ...variants.map((v) => v.attributes?.image_url),
  ].filter(Boolean)
  const views = [...new Set(rawViews)]

  const swatchColor = (name) => {
    const n = String(name || '').toLowerCase().trim()
    if (n === 'red') return '#c53030'
    if (n === 'black') return '#1a202c'
    if (n === 'white') return '#ffffff'
    if (n === 'off-white' || n === 'off white' || n === 'cream') return '#f5f0e6'
    if (n === 'blue') return '#2b6cb0'
    if (n === 'navy blue' || n === 'navy') return '#1a365d'
    if (n === 'green') return '#2f855a'
    if (n === 'yellow') return '#d69e2e'
    if (n === 'orange') return '#dd6b20'
    if (n === 'pink') return '#d53f8c'
    if (n === 'dark pink') return '#b83280'
    if (n === 'baby pink') return '#fbb6ce'
    if (n === 'brown') return '#744210'
    if (n === 'colorful' || n.includes('custom') || n.includes('mix')) return 'conic-gradient(#c53030, #d69e2e, #2f855a, #2b6cb0, #c53030)'
    return '#cbd5e0'
  }

  const customMixConfig = specs.custom_mix || null
  const isCustomMixSelected = Boolean(
    customMixConfig &&
    (selectedVariant?.attributes?.Color === 'Custom / Mix' ||
      selectedVariant?.attributes?.Option === 'Custom / Mix')
  )
  const mixTotalTarget = Number(customMixConfig?.total || 10)
  const mixCurrentTotal = Object.values(mixCounts).reduce((a, b) => a + Number(b || 0), 0)

  const addToCart = async () => {
    if (isCustomMixSelected && mixMode === 'custom' && mixCurrentTotal !== mixTotalTarget) {
      setStatus({
        ok: false,
        message: `Please select exactly ${mixTotalTarget} ${customMixConfig.unit || 'pieces'} for your custom mix (currently ${mixCurrentTotal}/${mixTotalTarget}), or choose Seller's Choice.`,
      })
      return
    }
    setBusy(true)
    setStatus(null)
    try {
      let customOptions = null
      if (isCustomMixSelected) {
        customOptions = mixMode === 'seller'
          ? { mix_type: "Seller's Choice (Assorted)" }
          : { mix_type: 'Custom Mix', palette: mixCounts }
      }
      await add(product.id, metres, selectedVariant?.id || null, customOptions)
      setStatus({ ok: true, message: `${metres} ${specs.unit_label || 'unit'} of ${product.name} added to your cart.` })
    } catch (e) {
      setStatus({ ok: false, message: e.message })
    } finally {
      setBusy(false)
    }
  }

  const clamp = (value) => Math.max(step, Math.min(maxMetres, Math.round(value / step) * step))

  return (
    <>
      <div className="wrap">
        <nav className="breadcrumb" aria-label="Breadcrumb">
          <Link to="/shop">Catalogue</Link>
          <span className="sep">/</span>
          <Link to={`/shop?category=${product.category?.slug || ''}`}>{specs.fiber || product.category?.name || 'Notions'}</Link>
          <span className="sep">/</span>
          <span aria-current="page">Reference {specs.ref ? `N° ${specs.ref}` : ''}</span>
        </nav>

        <div className="pdp">
          <div className="pdp-media">
            <p className="eyebrow" style={{ marginBottom: 'var(--space-sm)' }}>
              {views.length > 1 ? `View ${String(view + 1).padStart(2, '0')} • counter plate` : 'Plate 01 • counter plate'}
            </p>
            {views[view] && <img src={views[view]} alt={product.name} />}
            {views.length > 1 && (
              <div style={{ display: 'flex', gap: '8px', marginTop: 'var(--space-sm)', flexWrap: 'wrap' }}>
                {views.map((src, idx) => (
                  <button
                    key={src}
                    type="button"
                    onClick={() => setView(idx)}
                    style={{
                      padding: 0,
                      border: view === idx ? '2px solid var(--ink, #1a1a1a)' : '1px solid #ddd',
                      borderRadius: '4px',
                      overflow: 'hidden',
                      width: '56px',
                      height: '56px',
                      cursor: 'pointer',
                      background: '#fff',
                    }}
                    aria-label={`View image ${idx + 1}`}
                  >
                    <img src={src} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                  </button>
                ))}
              </div>
            )}
            <div className="row row--between" style={{ marginTop: 'var(--space-sm)' }}>
              <span className="eyebrow tabular">Batch record: {specs.ref || 'BTH-00'}</span>
              <span className="eyebrow">Daylight verified</span>
            </div>
          </div>

          <div>
            <p className="eyebrow">{specs.maker || specs.origin || 'Buttonwalay'}</p>
            <h1 className="pdp-title">{product.name}</h1>

            <div className="row" style={{ gap: 'var(--space-md)', marginBottom: 'var(--space-md)' }}>
              {summary.count > 0 && (
                <span className="row" style={{ gap: '0.4rem' }}>
                  <span className="stars">{stars(summary.average)}</span>
                  <span className="t-body-sm muted">{Number(summary.average).toFixed(1)} / 5.0 · {summary.count} verified appraisal{summary.count === 1 ? '' : 's'}</span>
                </span>
              )}
              {outOfStock
                ? <span className="tag tag--error">Sold out</span>
                : <span className="tag tag--ok">In stock · {product.stock} {specs.unit_label || 'units'}</span>}
            </div>

            <p className="t-body-lg">{specs.short_description || product.description}</p>

            <div className="pdp-price">
              {money(price, product.currency)}
              {specs.unit_label && <span className="unit"> / {specs.unit_label}</span>}
            </div>

            {variants.length > 0 && (() => {
              const attrKeys = []
              variants.forEach((v) => {
                Object.keys(v.attributes || {}).forEach((k) => {
                  if (k !== 'image_url' && k !== 'Pack Size' && !attrKeys.includes(k)) {
                    attrKeys.push(k)
                  }
                })
              })

              const selectAttr = (key, val) => {
                const currentAttrs = { ...(selectedVariant?.attributes || {}), [key]: val }
                const match =
                  variants.find((v) => attrKeys.every((k) => v.attributes?.[k] === currentAttrs[k])) ||
                  variants.find((v) => v.attributes?.[key] === val)
                if (match) {
                  setSelectedVariant(match)
                  const img = match.attributes?.image_url
                  if (img) {
                    const idx = views.indexOf(img)
                    if (idx !== -1) setView(idx)
                  }
                }
              }

              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: 'var(--space-md)' }}>
                  {attrKeys.map((key) => {
                    const options = [...new Set(variants.map((v) => v.attributes?.[key]).filter(Boolean))]
                    const activeVal = selectedVariant?.attributes?.[key] || ''
                    return (
                      <div key={key}>
                        <span className="field-label" style={{ display: 'block', marginBottom: '6px' }}>
                          {key}: <strong>{activeVal || `Select ${key}`}</strong>
                        </span>
                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                          {options.map((val) => {
                            const isSelected = activeVal === val
                            return (
                              <button
                                key={val}
                                type="button"
                                onClick={() => selectAttr(key, val)}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '8px',
                                  padding: '6px 12px',
                                  borderRadius: '6px',
                                  border: isSelected ? '2px solid var(--ink, #1a1a1a)' : '1px solid #d1d5db',
                                  background: isSelected ? '#f9fafb' : '#ffffff',
                                  cursor: 'pointer',
                                  fontSize: '0.875rem',
                                  fontWeight: isSelected ? 600 : 400,
                                }}
                              >
                                {key.toLowerCase() === 'color' && (
                                  <span
                                    style={{
                                      width: '16px',
                                      height: '16px',
                                      borderRadius: '50%',
                                      background: swatchColor(val),
                                      border: '1px solid rgba(0,0,0,0.2)',
                                      display: 'inline-block',
                                    }}
                                  />
                                )}
                                <span>{val}</span>
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )
                  })}

                  {isCustomMixSelected && (
                    <div style={{ padding: '14px', border: '1px solid #e2e8f0', borderRadius: '8px', background: '#f8fafc' }}>
                      <div style={{ fontWeight: 600, fontSize: '0.9rem', marginBottom: '8px' }}>
                        Custom Box Palette ({mixTotalTarget} {customMixConfig.unit || 'pieces'} total)
                      </div>
                      <div style={{ display: 'flex', gap: '12px', marginBottom: '10px', flexWrap: 'wrap' }}>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontSize: '0.875rem' }}>
                          <input
                            type="radio"
                            name="mixMode"
                            checked={mixMode === 'seller'}
                            onChange={() => setMixMode('seller')}
                          />
                          <span>Ship Seller&apos;s Choice (Assorted Mix)</span>
                        </label>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontSize: '0.875rem' }}>
                          <input
                            type="radio"
                            name="mixMode"
                            checked={mixMode === 'custom'}
                            onChange={() => setMixMode('custom')}
                          />
                          <span>Build Your Own {mixTotalTarget}-Piece Mix</span>
                        </label>
                      </div>

                      {mixMode === 'custom' && (
                        <div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                            {(customMixConfig.colors || []).map((c) => {
                              const count = Number(mixCounts[c] || 0)
                              return (
                                <div key={c} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', maxWidth: '300px' }}>
                                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '0.875rem' }}>
                                    <span style={{ width: '12px', height: '12px', borderRadius: '50%', background: swatchColor(c), border: '1px solid rgba(0,0,0,0.2)', display: 'inline-block' }} />
                                    {c}
                                  </span>
                                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                                    <button
                                      type="button"
                                      className="btn btn--outline btn--sm"
                                      style={{ padding: '2px 8px' }}
                                      onClick={() => setMixCounts((prev) => ({ ...prev, [c]: Math.max(0, (prev[c] || 0) - 1) }))}
                                    >
                                      −
                                    </button>
                                    <span className="tabular" style={{ minWidth: '24px', textAlign: 'center', fontWeight: 600 }}>{count}</span>
                                    <button
                                      type="button"
                                      className="btn btn--outline btn--sm"
                                      style={{ padding: '2px 8px' }}
                                      onClick={() => {
                                        if (mixCurrentTotal < mixTotalTarget) {
                                          setMixCounts((prev) => ({ ...prev, [c]: (prev[c] || 0) + 1 }))
                                        }
                                      }}
                                    >
                                      +
                                    </button>
                                  </div>
                                </div>
                              )
                            })}
                          </div>
                          <div style={{ marginTop: '8px', fontSize: '0.82rem', fontWeight: 600, color: mixCurrentTotal === mixTotalTarget ? '#2e7d32' : '#c05621' }}>
                            Selected: {mixCurrentTotal} / {mixTotalTarget} {customMixConfig.unit || 'pieces'}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            })()}

            <div className="pdp-specs">
              {specRows(specs).map(([label, value]) => (
                <div className="spec-line" key={label}>
                  <span className="k">{label}</span>
                  <span className="tabular">{value}</span>
                </div>
              ))}
            </div>

            <div className="row" style={{ gap: 'var(--space-lg)' }}>
              <div>
                <span className="field-label">Quantity</span>
                <div className="qty">
                  <button type="button" onClick={() => setMetres((m) => clamp(m - step))} aria-label="Reduce quantity">–</button>
                  <input
                    aria-label={`Quantity in ${unit}`}
                    type="number"
                    min={step}
                    step={step}
                    max={maxMetres}
                    value={metres}
                    onChange={(e) => setMetres(clamp(Number(e.target.value) || step))}
                  />
                  <button type="button" onClick={() => setMetres((m) => clamp(m + step))} aria-label="Add quantity">+</button>
                </div>
                <span className="field-help">
                  {isContinuous ? `Sold in ${step} increments` : `Supplied as ${specs.unit_label || 'one unit'}`}
                </span>
              </div>
              <div>
                <span className="field-label">Line total</span>
                <p className="tabular" style={{ fontSize: 'var(--title-lg)', margin: '0.35rem 0 0' }}>
                  {money(lineTotal, product.currency)}
                </p>
              </div>
            </div>

            <div className="pdp-actions" style={{ marginTop: 'var(--space-lg)' }}>
              <button className="btn" onClick={addToCart} disabled={outOfStock || busy}>
                {busy ? 'Adding…' : `Add ${metres} ${specs.unit_label || 'unit'} to Cart — ${money(lineTotal, product.currency)}`}
              </button>
              {specs.swatch_price && (
                <Link className="btn btn--outline" to={`/product/all-purpose-thread-card-24`}>
                  Order the 24-Card {money(specs.swatch_price, product.currency)}
                </Link>
              )}
            </div>

            {status && (
              <p className={`alert ${status.ok ? 'alert-ok' : 'alert-error'}`} style={{ marginTop: 'var(--space-md)' }}>
                {status.message}
              </p>
            )}

            <div className="grid grid--3" style={{ marginTop: 'var(--space-lg)', gap: 'var(--space-md)' }}>
              {PROJECTS.slice(0, specs.unit === 'metre' ? 2 : 1).map((p) => (
                <div key={p.label}>
                  <span className="eyebrow">{p.label}</span>
                  <p className="tabular muted" style={{ margin: '0.2rem 0 0' }}>
                    {p.metres}m • {money(price * p.metres, product.currency)}
                  </p>
                </div>
              ))}
              {specs.unit === 'metre' && (
                <div>
                  <span className="eyebrow">Full roll (50m)</span>
                  <p className="tabular muted" style={{ margin: '0.2rem 0 0' }}>
                    {money(price * 50 * 0.85, product.currency)} · 15% Bulk Discount
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>

        <section className="section" style={{ marginTop: 'var(--space-xl)' }}>
          <div className="section-head">
            <div>
              <p className="eyebrow">01</p>
              <h2>Technical Specifications</h2>
            </div>
            <span className="eyebrow">{specs.composition || ''}</span>
          </div>
          <div className="grid grid--split">
            <div className="prose">
              <p>{dossier.summary || product.description}</p>
              {dossier.stability && <p className="t-body-sm muted">Dimensional stability: {dossier.stability}</p>}
            </div>
            <div className="panel">
              <div className="panel-head"><span className="eyebrow">Batch record</span><span className="tabular muted">{specs.ref || '—'}</span></div>
              {specRows(specs).map(([label, value]) => (
                <div className="spec-line" key={`b-${label}`}>
                  <span className="k">{label}</span>
                  <span className="tabular">{value}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {(dossier.construction || dossier.care) && (
          <section className="section">
            <div className="section-head">
              <div>
                <p className="eyebrow">02 — 03</p>
                <h2>Use, Construction &amp; Care</h2>
              </div>
            </div>
            <div className="grid grid--split">
              {dossier.construction && (
                <div>
                  <h3>Construction notes</h3>
                  {Object.entries(dossier.construction).map(([key, value]) => (
                    <div className="spec-line" key={key} style={{ display: 'block', borderBottom: '1px solid var(--hairline)', padding: '0.6rem 0' }}>
                      <span className="k" style={{ display: 'block' }}>{key}</span>
                      <span className="t-body-sm">{value}</span>
                    </div>
                  ))}
                </div>
              )}
              {dossier.care && (
                <div>
                  <h3>Care &amp; storage protocol</h3>
                  {Object.entries(dossier.care).map(([key, value]) => (
                    <div className="spec-line" key={key} style={{ display: 'block', borderBottom: '1px solid var(--hairline)', padding: '0.6rem 0' }}>
                      <span className="k" style={{ display: 'block' }}>{key}</span>
                      <span className="t-body-sm">{value}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        <section className="section">
          <div className="section-head">
            <div>
              <p className="eyebrow">Maker appraisals</p>
              <h2>Workroom Notes</h2>
            </div>
            <div className="right">
              <span className="stars">{stars(summary.average)}</span>
              <p className="eyebrow tabular" style={{ margin: 0 }}>
                {Number(summary.average || 0).toFixed(1)} / 5.0 ({summary.count} verified note{summary.count === 1 ? '' : 's'})
              </p>
            </div>
          </div>

          {reviews.length === 0 ? (
            <p className="empty">
              No appraisal recorded for this notion yet. Verified buyers may publish the first note once their order is paid.
            </p>
          ) : (
            <div className="review-list">
              {reviews.map((r) => (
                <article className="review-item" key={r.id}>
                  <div className="review-item__head">
                    <div>
                      <p className="review-item__who">{r.author}{r.is_verified_purchase ? ' · verified purchase' : ''}</p>
                      <h3 className="review-item__title">{r.title}</h3>
                    </div>
                    <div className="right">
                      <span className="stars">{stars(r.rating)}</span>
                      <p className="eyebrow" style={{ margin: 0 }}>{dateLabel(r.created_at)}</p>
                    </div>
                  </div>
                  <p className="review-item__body">“{r.body}”</p>
                  <div className="review-item__facts">
                    <div><span className="eyebrow">Notion</span><span className="tabular">{product.name}</span></div>
                    <div><span className="eyebrow">Reference</span><span className="tabular">{specs.ref || '—'}</span></div>
                    <div><span className="eyebrow">Rating</span><span className="tabular">{r.rating}/5 from a verified buyer</span></div>
                  </div>
                </article>
              ))}
            </div>
          )}

          {summary.count > 0 && !user && (
            <p className="note" style={{ marginTop: 'var(--space-md)' }}>
              Sign in with the account used for the purchase to submit an appraisal note.
              {' '}<Link className="link-u" to="/auth">Sign in</Link>
            </p>
          )}
        </section>

        {related.length > 0 && (
          <section className="section">
            <div className="section-head">
              <div>
                <p className="eyebrow">Same chapter</p>
                <h2>More from this chapter</h2>
              </div>
              <Link className="eyebrow link-u" to={`/shop?category=${product.category?.slug || ''}`}>View chapter</Link>
            </div>
            <div className="cloth-grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
              {related.map((p) => <ClothCard key={p.id} product={p} />)}
            </div>
          </section>
        )}
      </div>
    </>
  )
}
