import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../services/api.js'
import { useCart, useAuth } from '../stores/store.js'
import { useQuote } from '../hooks/useQuote.js'
import { QuoteTotals } from '../components/QuoteTotals.jsx'
import { CouponField } from '../components/CouponField.jsx'
import { AddressBook } from '../components/AddressBook.jsx'
import { money, titleCase } from '../lib/format.js'

const EMPTY = {
  email: '',
  full_name: '',
  line1: '',
  line2: '',
  city: '',
  region: '',
  postal_code: '',
  country: 'PK',
  phone: '',
  notes: '',
}

export function Checkout() {
  const navigate = useNavigate()
  const { lines, refresh } = useCart()
  const user = useAuth((s) => s.user)
  const [step, setStep] = useState(1)
  const [form, setForm] = useState(EMPTY)
  const [errors, setErrors] = useState({})
  const [order, setOrder] = useState(null)
  const [busy, setBusy] = useState(false)
  const [couponCode, setCouponCode] = useState('')
  const [shippingCode, setShippingCode] = useState('')
  const [packagingOptions, setPackagingOptions] = useState([])
  const [packaging, setPackaging] = useState('standard')
  const [paymentMethods, setPaymentMethods] = useState([])
  const [paymentMethod, setPaymentMethod] = useState('cod')
  const [paymentRef, setPaymentRef] = useState('')
  const [copiedField, setCopiedField] = useState(null)

  const { quote } = useQuote({
    country: form.country || 'PK',
    region: form.region || '',
    couponCode,
    shippingCode,
  })

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))

  const copyToClipboard = (text, fieldName) => {
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(text)
      setCopiedField(fieldName)
      setTimeout(() => setCopiedField(null), 2500)
    }
  }

  // Load active payment methods from backend
  useEffect(() => {
    api.get('/payments')
      .then(({ data }) => {
        let list = []
        if (Array.isArray(data?.methods)) {
          list = data.methods
        } else if (data?.methods && typeof data.methods === 'object') {
          list = Object.entries(data.methods).map(([k, v]) => ({ id: k, ...v }))
        }
        if (list.length > 0) {
          const active = list.filter((m) => m.enabled !== false)
          const selected = active.length > 0 ? active : list
          setPaymentMethods(selected)
          if (!selected.some((m) => m.id === paymentMethod)) {
            setPaymentMethod(selected[0].id)
          }
        }
      })
      .catch(() => {})
  }, [])

  // Load active packaging options from admin/backend dynamically
  useEffect(() => {
    api.get('/shipping?packaging=1')
      .then(({ data }) => {
        if (Array.isArray(data.packaging)) {
          const active = data.packaging.filter((p) => p.is_active !== false)
          setPackagingOptions(active)
          if (active.length > 0 && !active.some((p) => (p.id || p.code) === packaging)) {
            setPackaging(active[0].id || active[0].code)
          }
        }
      })
      .catch(() => {})
  }, [])

  // Sync default shipping method from quote
  useEffect(() => {
    if (quote?.shipping?.code && !shippingCode) {
      setShippingCode(quote.shipping.code)
    }
  }, [quote, shippingCode])

  // Pre-fill email and name from logged in user
  useEffect(() => {
    if (user?.email) {
      setForm((f) => ({
        ...f,
        email: f.email || user.email,
        full_name: f.full_name || user.name || '',
      }))
    }
  }, [user])

  const submit = async () => {
    setBusy(true)
    setErrors({})
    try {
      const { data } = await api.post('/checkout', {
        email: user?.email || form.email || undefined,
        shipping_address: {
          full_name: form.full_name,
          line1: form.line1,
          line2: form.line2 || undefined,
          city: form.city,
          region: form.region || undefined,
          postal_code: form.postal_code || undefined,
          country: form.country || 'PK',
          phone: form.phone || undefined,
        },
        billing_address: null,
        coupon_code: couponCode || undefined,
        shipping_code: shippingCode || undefined,
        packaging: packaging || undefined,
        payment_method: paymentMethod || 'cod',
        payment_reference: paymentRef || undefined,
        notes: form.notes || undefined,
      })
      setOrder(data.order)
      await refresh()
    } catch (err) {
      if (err.fields && Object.keys(err.fields).length > 0) {
        setErrors(err.fields)
        setStep(2)
      } else {
        setErrors({ _root: err.message })
      }
    } finally {
      setBusy(false)
    }
  }

  // --- ORDER CONFIRMATION SCREEN ---
  if (order) {
    return (
      <div className="wrap wrap--narrow">
        <p className="eyebrow">Order Confirmed · Order #{String(order.id).padStart(6, '0')}</p>
        <h1 style={{ marginTop: 'var(--space-sm)' }}>Thank You! Your Order Has Been Placed</h1>
        <p className="t-body-lg muted">
          Your order #{String(order.id).padStart(6, '0')} has been received and is being processed.
          Confirmation and invoice details have been sent to{' '}
          <strong>{order.customer_email || form.email || 'your email'}</strong>.
        </p>

        {/* Order Status Tracking Steps */}
        <div className="panel" style={{ marginTop: 'var(--space-lg)' }}>
          <div className="panel-head">
            <h2 style={{ margin: 0, fontSize: 'var(--title-lg)' }}>Order Status &amp; Tracking</h2>
            <span className="tag tag--ok">Status: {titleCase(order.status)}</span>
          </div>
          <div className="ledger">
            {[
              ['01', 'Order Received', 'Your order details have been recorded.', 'Completed'],
              ['02', 'Packaging & Quality Check', 'Items measured, inspected, and packed safely.', 'In Progress'],
              ['03', 'Handed to Courier', 'Dispatched with tracking for delivery across Pakistan.', 'Scheduled'],
              ['04', 'Delivered', 'Delivered to your address.', 'Pending'],
            ].map(([idx, title, body, state]) => (
              <div className="ledger-row" key={idx} style={{ gridTemplateColumns: '52px 1fr auto' }}>
                <span className="tabular muted">{idx}</span>
                <span>
                  <span className="tabular" style={{ display: 'block' }}>{title}</span>
                  <span className="t-body-sm muted">{body}</span>
                </span>
                <span className="eyebrow right">{state}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Order Details & Summary Grid */}
        <div className="grid grid--split" style={{ marginTop: 'var(--space-lg)' }}>
          <div className="panel">
            <p className="eyebrow">Delivery Address</p>
            <p className="tabular" style={{ marginTop: 'var(--space-sm)' }}>{form.full_name}</p>
            <p className="t-body-sm muted">
              {form.line1}{form.line2 ? `, ${form.line2}` : ''}<br />
              {form.city}{form.region ? `, ${form.region}` : ''} {form.postal_code}<br />
              {form.country}{form.phone ? ` · Phone: ${form.phone}` : ''}
            </p>
            <p className="eyebrow" style={{ marginTop: 'var(--space-md)' }}>Shipping Method</p>
            <p className="t-body-sm muted">
              {order.shipping_method_name || quote?.shipping?.name || 'Standard Courier Delivery'}
            </p>
            {form.notes && (
              <>
                <p className="eyebrow" style={{ marginTop: 'var(--space-md)' }}>Delivery Notes</p>
                <p className="t-body-sm muted">{form.notes}</p>
              </>
            )}
          </div>

          <div className="panel">
            <p className="eyebrow">Payment &amp; Billing</p>
            {order.payment_method === 'bank_transfer' ? (
              <div style={{ marginTop: 'var(--space-sm)' }}>
                <span className="badge" style={{ background: '#fff3cd', color: '#856404', padding: '4px 8px', borderRadius: '4px', fontWeight: 600, display: 'inline-block', marginBottom: '8px' }}>
                  Direct Bank Transfer Pending
                </span>
                <p className="t-body-sm">
                  Please transfer <strong>{money(order.total, order.currency)}</strong> to the account below:
                </p>
                <div style={{ background: '#f8f9fa', padding: '12px', borderRadius: '6px', fontSize: '0.9em', margin: '8px 0', border: '1px solid #e9ecef', lineHeight: 1.6 }}>
                  <div><strong>Bank:</strong> {paymentMethods.find(m => m.id === 'bank_transfer')?.bank_name || 'Meezan Bank Limited'}</div>
                  <div><strong>Account Title:</strong> {paymentMethods.find(m => m.id === 'bank_transfer')?.account_title || 'Buttonwalay Pvt Ltd'}</div>
                  <div><strong>Account Number:</strong> {paymentMethods.find(m => m.id === 'bank_transfer')?.account_number || '01020304050607'}</div>
                  {(paymentMethods.find(m => m.id === 'bank_transfer')?.iban || 'PK00MEZN0000000102030405') && (
                    <div><strong>IBAN:</strong> {paymentMethods.find(m => m.id === 'bank_transfer')?.iban || 'PK00MEZN0000000102030405'}</div>
                  )}
                  <div style={{ marginTop: '4px', color: '#555' }}>
                    <strong>Reference:</strong> Order #{order.id} {order.payment_reference ? `· Trx: ${order.payment_reference}` : ''}
                  </div>
                </div>
                {(paymentMethods.find(m => m.id === 'bank_transfer')?.whatsapp_number || '03001234567') && (
                  <p style={{ marginTop: '8px' }}>
                    <a
                      href={`https://wa.me/${(paymentMethods.find(m => m.id === 'bank_transfer')?.whatsapp_number || '03001234567').replace(/[^0-9]/g, '')}?text=Assalam-o-Alaikum, here is the payment screenshot for Order %23${order.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn--outline"
                      style={{ fontSize: '0.85em', padding: '6px 12px' }}
                    >
                      💬 Send Receipt to WhatsApp ({paymentMethods.find(m => m.id === 'bank_transfer')?.whatsapp_number || '03001234567'})
                    </a>
                  </p>
                )}
              </div>
            ) : (
              <div style={{ marginTop: 'var(--space-sm)' }}>
                <span className="badge" style={{ background: '#d4edda', color: '#155724', padding: '4px 8px', borderRadius: '4px', fontWeight: 600, display: 'inline-block', marginBottom: '8px' }}>
                  Cash on Delivery (COD)
                </span>
                <p className="t-body-sm muted">
                  Pay <strong>{money(order.total, order.currency)}</strong> with exact cash to the courier delivery rider upon arrival.
                </p>
              </div>
            )}
            <div className="spec-line" style={{ marginTop: '12px' }}><span className="k">Total Amount</span><span className="tabular">{money(order.total, order.currency)}</span></div>
            {order.coupon && (
              <div className="spec-line">
                <span className="k">Discount Applied</span>
                <span className="tabular">{order.coupon.code} · −{money(order.coupon.discount, order.currency)}</span>
              </div>
            )}
            <div className="spec-line"><span className="k">Invoice</span><span className="tabular">Generated &amp; Attached</span></div>
          </div>
        </div>

        <div className="row" style={{ marginTop: 'var(--space-lg)', gap: 'var(--space-sm)' }}>
          <Link className="btn" to="/account">View My Orders</Link>
          <Link className="btn btn--outline" to="/shop">Continue Shopping</Link>
        </div>
      </div>
    )
  }

  // --- EMPTY CART STATE ---
  if (lines.length === 0) {
    return (
      <div className="wrap">
        <h1>Checkout</h1>
        <p className="muted">Your shopping cart is currently empty.</p>
        <Link className="btn" to="/shop">Browse Catalog</Link>
      </div>
    )
  }

  const quoteMatchesForm = !quote?.shipping?.code || !shippingCode || quote.shipping.code === shippingCode

  return (
    <div className="wrap">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link to="/cart">Cart</Link>
        <span className="sep">/</span>
        <span aria-current="page">Checkout</span>
      </nav>

      <div className="section-head">
        <div>
          <h1>Checkout</h1>
          <p className="eyebrow" style={{ marginTop: 'var(--space-sm)' }}>
            Clean &amp; Secure Checkout · Fast Delivery Across Pakistan
          </p>
        </div>
        <span className="eyebrow">Step {step} of 3</span>
      </div>

      {/* Progress Steps */}
      <div className="steps" style={{ marginBottom: 'var(--space-lg)' }}>
        {['Contact Details', 'Delivery Address', 'Review & Payment'].map((label, i) => (
          <button
            key={label}
            className={`step${step === i + 1 ? ' is-current' : ''}`}
            onClick={() => (i + 1 < step ? setStep(i + 1) : undefined)}
            type="button"
          >
            {String(i + 1).padStart(2, '0')} · {label}
          </button>
        ))}
      </div>

      {errors._root && <p className="alert alert-error" style={{ marginBottom: 'var(--space-md)' }}>{errors._root}</p>}

      <div className="grid grid--detail">
        <div>
          {/* STEP 1: CONTACT DETAILS */}
          {step === 1 && (
            <form className="panel" onSubmit={(e) => { e.preventDefault(); setStep(2) }}>
              <div className="panel-head">
                <h2 style={{ margin: 0, fontSize: 'var(--title-lg)' }}>Step 01 — Contact Information</h2>
                <span className="eyebrow">Contact Details</span>
              </div>

              {!user && (
                <>
                  <div className="field">
                    <label htmlFor="f-email">Email Address *</label>
                    <input
                      id="f-email"
                      type="email"
                      value={form.email || ''}
                      onChange={set('email')}
                      placeholder="e.g. name@example.com"
                      required
                    />
                    <span className="field-help">Order confirmation and invoice receipt will be sent here.</span>
                    {errors.email && <p className="field-error">{errors.email}</p>}
                  </div>
                  <p className="t-body-sm muted">
                    Already have an account? <Link className="link-u" to="/auth">Sign in</Link> to use your saved addresses.
                  </p>
                </>
              )}

              {user && (
                <div style={{ marginBottom: 'var(--space-md)' }}>
                  <p className="eyebrow" style={{ marginBottom: 'var(--space-sm)' }}>Saved Delivery Addresses</p>
                  <AddressBook
                    compact
                    selectedId={null}
                    onSelect={(a) => setForm((f) => ({
                      ...f,
                      full_name: a.full_name,
                      line1: a.line1,
                      line2: a.line2 || '',
                      city: a.city,
                      region: a.region || '',
                      postal_code: a.postal_code,
                      country: a.country || 'PK',
                      phone: a.phone || '',
                    }))}
                  />
                  <p className="t-body-sm muted">Click an address to auto-fill, or enter delivery details in step 2.</p>
                </div>
              )}

              <div className="field">
                <label htmlFor="f-phone">Mobile / WhatsApp Number</label>
                <input
                  id="f-phone"
                  type="tel"
                  value={form.phone || ''}
                  onChange={set('phone')}
                  placeholder="e.g. 0300-1234567"
                />
                <span className="field-help">Used by courier rider to coordinate delivery at your doorstep.</span>
              </div>

              <button className="btn" type="submit" style={{ marginTop: 'var(--space-md)' }}>
                Continue to Delivery Address
              </button>
            </form>
          )}

          {/* STEP 2: DELIVERY ADDRESS & SHIPPING */}
          {step === 2 && (
            <form className="panel" onSubmit={(e) => { e.preventDefault(); setStep(3) }}>
              <div className="panel-head">
                <h2 style={{ margin: 0, fontSize: 'var(--title-lg)' }}>Step 02 — Delivery Address &amp; Shipping</h2>
                <button type="button" className="eyebrow link-u" onClick={() => setStep(1)}>
                  Edit Contact Details
                </button>
              </div>

              <div className="grid grid--2">
                <div className="field" style={{ marginBottom: 0 }}>
                  <label htmlFor="f-full_name">Full Name *</label>
                  <input
                    id="f-full_name"
                    name="full_name"
                    value={form.full_name}
                    onChange={set('full_name')}
                    placeholder="Recipient's full name"
                    required
                  />
                  {errors['shipping_address.full_name'] && <p className="field-error">{errors['shipping_address.full_name']}</p>}
                </div>

                <div className="field" style={{ marginBottom: 0 }}>
                  <label htmlFor="f-country">Country</label>
                  <input
                    id="f-country"
                    name="country"
                    value={form.country}
                    onChange={set('country')}
                    maxLength={2}
                    placeholder="PK"
                    required
                  />
                  {errors['shipping_address.country'] && <p className="field-error">{errors['shipping_address.country']}</p>}
                </div>

                <div className="field" style={{ gridColumn: 'span 2', marginBottom: 0 }}>
                  <label htmlFor="f-line1">Street Address / House No. *</label>
                  <input
                    id="f-line1"
                    name="line1"
                    value={form.line1}
                    onChange={set('line1')}
                    placeholder="House / Flat / Plot #, Street, Sector / Area"
                    required
                  />
                  {errors['shipping_address.line1'] && <p className="field-error">{errors['shipping_address.line1']}</p>}
                </div>

                <div className="field" style={{ gridColumn: 'span 2', marginBottom: 0 }}>
                  <label htmlFor="f-line2">Apartment / Suite / Landmark (Optional)</label>
                  <input
                    id="f-line2"
                    name="line2"
                    value={form.line2 || ''}
                    onChange={set('line2')}
                    placeholder="Nearest landmark, floor, or building name"
                  />
                </div>

                <div className="field" style={{ marginBottom: 0 }}>
                  <label htmlFor="f-city">City *</label>
                  <input
                    id="f-city"
                    name="city"
                    value={form.city}
                    onChange={set('city')}
                    placeholder="e.g. Karachi, Lahore, Islamabad"
                    required
                  />
                  {errors['shipping_address.city'] && <p className="field-error">{errors['shipping_address.city']}</p>}
                </div>

                <div className="field" style={{ marginBottom: 0 }}>
                  <label htmlFor="f-region">Province / State</label>
                  <input
                    id="f-region"
                    name="region"
                    value={form.region || ''}
                    onChange={set('region')}
                    placeholder="e.g. Sindh, Punjab, ICT"
                  />
                </div>

                <div className="field" style={{ marginBottom: 0 }}>
                  <label htmlFor="f-postal_code">Postal Code (Optional)</label>
                  <input
                    id="f-postal_code"
                    name="postal_code"
                    value={form.postal_code || ''}
                    onChange={set('postal_code')}
                    placeholder="e.g. 75500"
                  />
                </div>
              </div>

              {/* DYNAMIC SHIPPING METHOD SELECTION */}
              {quote?.shipping?.options?.length > 0 && (
                <div style={{ marginTop: 'var(--space-lg)' }}>
                  <p className="eyebrow" style={{ marginBottom: 'var(--space-sm)' }}>Select Shipping Method</p>
                  <div className="ship-list">
                    {quote.shipping.options.map((o) => (
                      <label key={o.code} className={`ship-option${shippingCode === o.code ? ' is-selected' : ''}`}>
                        <input
                          type="radio"
                          name="shipping"
                          value={o.code}
                          checked={shippingCode === o.code}
                          onChange={() => setShippingCode(o.code)}
                        />
                        <span>
                          <span className="name">{o.name}</span>
                          {o.description && <span className="hint" style={{ display: 'block' }}>{o.description}</span>}
                          {o.estimated_days_min && (
                            <span className="hint" style={{ display: 'block' }}>
                              Delivery: {o.estimated_days_min}–{o.estimated_days_max} business days
                            </span>
                          )}
                        </span>
                        <span className="price">
                          {Number(o.price) === 0 ? 'Free' : money(o.price, quote.currency || 'PKR')}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {/* DYNAMIC PACKAGING OPTIONS (If multiple active options configured by Admin) */}
              {packagingOptions.length > 1 && (
                <div style={{ marginTop: 'var(--space-lg)' }}>
                  <p className="eyebrow" style={{ marginBottom: 'var(--space-sm)' }}>Packaging Preference</p>
                  <div className="ship-list">
                    {packagingOptions.map((opt) => {
                      const optCode = opt.code || opt.id
                      return (
                        <label
                          key={optCode}
                          className={`ship-option${packaging === optCode ? ' is-selected' : ''}`}
                          style={{ gridTemplateColumns: '20px 1fr' }}
                        >
                          <input
                            type="radio"
                            name="packaging"
                            value={optCode}
                            checked={packaging === optCode}
                            onChange={() => setPackaging(optCode)}
                          />
                          <span>
                            <span className="name">{opt.name}</span>
                            {opt.description && <span className="hint" style={{ display: 'block' }}>{opt.description}</span>}
                          </span>
                        </label>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* OPTIONAL DELIVERY INSTRUCTIONS / NOTES */}
              <div className="field" style={{ marginTop: 'var(--space-lg)', marginBottom: 0 }}>
                <label htmlFor="f-notes">Delivery Instructions / Special Notes (Optional)</label>
                <textarea
                  id="f-notes"
                  rows={2}
                  value={form.notes}
                  onChange={set('notes')}
                  placeholder="e.g. Call upon arrival, leave with security guard, or any specific instructions."
                />
              </div>

              {/* COUPON / DISCOUNT FIELD */}
              <div style={{ marginTop: 'var(--space-md)' }}>
                <CouponField
                  code={couponCode}
                  onChange={setCouponCode}
                  subtotal={quote?.subtotal || '0.00'}
                />
              </div>

              {Object.entries(errors).filter(([k]) => k !== '_root').map(([k, v]) => (
                <p key={k} className="field-error">{k}: {v}</p>
              ))}

              <button className="btn" type="submit" style={{ marginTop: 'var(--space-lg)' }}>
                Continue to Review &amp; Payment
              </button>
            </form>
          )}

          {/* STEP 3: REVIEW & PLACE ORDER */}
          {step === 3 && (
            <div className="panel">
              <div className="panel-head">
                <h2 style={{ margin: 0, fontSize: 'var(--title-lg)' }}>Step 03 — Order Review &amp; Payment</h2>
                <span className="eyebrow">Cash on Delivery / Invoice</span>
              </div>

              {/* Payment Method Selector */}
              <div style={{ marginTop: 'var(--space-md)' }}>
                <p className="eyebrow" style={{ marginBottom: '8px' }}>Select Payment Method</p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 'var(--space-sm)' }}>
                  
                  {/* COD Option */}
                  <label
                    className={`ship-option ${paymentMethod === 'cod' ? 'is-selected' : ''}`}
                    onClick={() => setPaymentMethod('cod')}
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '12px',
                      padding: '14px',
                      borderRadius: 'var(--radius-md)',
                      border: paymentMethod === 'cod' ? '2px solid var(--accent, #1a1a1a)' : '1px solid #ddd',
                      background: paymentMethod === 'cod' ? '#fcfbf8' : '#fff',
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="radio"
                      name="payment_method"
                      value="cod"
                      checked={paymentMethod === 'cod'}
                      onChange={() => setPaymentMethod('cod')}
                      style={{ marginTop: '3px', accentColor: 'var(--accent, #1a1a1a)' }}
                    />
                    <div>
                      <strong style={{ display: 'block', fontSize: '1em' }}>💵 Cash on Delivery (COD)</strong>
                      <span className="muted t-body-xs" style={{ display: 'block', marginTop: '2px' }}>
                        Pay cash directly to the courier rider upon parcel delivery.
                      </span>
                    </div>
                  </label>

                  {/* Bank Transfer Option */}
                  <label
                    className={`ship-option ${paymentMethod === 'bank_transfer' ? 'is-selected' : ''}`}
                    onClick={() => setPaymentMethod('bank_transfer')}
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '12px',
                      padding: '14px',
                      borderRadius: 'var(--radius-md)',
                      border: paymentMethod === 'bank_transfer' ? '2px solid var(--accent, #1a1a1a)' : '1px solid #ddd',
                      background: paymentMethod === 'bank_transfer' ? '#fcfbf8' : '#fff',
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="radio"
                      name="payment_method"
                      value="bank_transfer"
                      checked={paymentMethod === 'bank_transfer'}
                      onChange={() => setPaymentMethod('bank_transfer')}
                      style={{ marginTop: '3px', accentColor: 'var(--accent, #1a1a1a)' }}
                    />
                    <div>
                      <strong style={{ display: 'block', fontSize: '1em' }}>🏦 Direct Bank Transfer (IBFT)</strong>
                      <span className="muted t-body-xs" style={{ display: 'block', marginTop: '2px' }}>
                        Transfer via mobile banking app (Meezan, HBL, Nayapay, Sadapay, etc.).
                      </span>
                    </div>
                  </label>
                </div>

                {/* Bank Transfer Details Card */}
                {paymentMethod === 'bank_transfer' && (
                  <div style={{ marginTop: 'var(--space-sm)', padding: '16px', background: '#f8f9fa', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                      <span className="eyebrow" style={{ color: 'var(--ochre, #b26a00)' }}>Official Store Bank Account Details</span>
                      <span className="badge" style={{ fontSize: '0.75em', background: '#e2e8f0', padding: '2px 6px', borderRadius: '4px' }}>Fast IBFT</span>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px', fontSize: '0.9em', marginTop: '8px' }}>
                      <div>
                        <span className="muted t-body-xs" style={{ display: 'block' }}>Bank Name</span>
                        <strong>{paymentMethods.find(m => m.id === 'bank_transfer')?.bank_name || 'Meezan Bank Limited'}</strong>
                      </div>
                      <div>
                        <span className="muted t-body-xs" style={{ display: 'block' }}>Account Title</span>
                        <strong>{paymentMethods.find(m => m.id === 'bank_transfer')?.account_title || 'Buttonwalay Pvt Ltd'}</strong>
                      </div>
                      <div>
                        <span className="muted t-body-xs" style={{ display: 'block' }}>Account Number</span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <strong style={{ fontFamily: 'monospace', letterSpacing: '0.5px' }}>
                            {paymentMethods.find(m => m.id === 'bank_transfer')?.account_number || '01020304050607'}
                          </strong>
                          <button
                            type="button"
                            className="btn btn--outline"
                            style={{ padding: '2px 8px', fontSize: '0.75em' }}
                            onClick={() => copyToClipboard(paymentMethods.find(m => m.id === 'bank_transfer')?.account_number || '01020304050607', 'acc')}
                          >
                            {copiedField === 'acc' ? 'Copied!' : 'Copy'}
                          </button>
                        </div>
                      </div>
                      {(paymentMethods.find(m => m.id === 'bank_transfer')?.iban || 'PK00MEZN0000000102030405') && (
                        <div>
                          <span className="muted t-body-xs" style={{ display: 'block' }}>IBAN</span>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <strong style={{ fontFamily: 'monospace', fontSize: '0.85em' }}>
                              {paymentMethods.find(m => m.id === 'bank_transfer')?.iban || 'PK00MEZN0000000102030405'}
                            </strong>
                            <button
                              type="button"
                              className="btn btn--outline"
                              style={{ padding: '2px 8px', fontSize: '0.75em' }}
                              onClick={() => copyToClipboard(paymentMethods.find(m => m.id === 'bank_transfer')?.iban || 'PK00MEZN0000000102030405', 'iban')}
                            >
                              {copiedField === 'iban' ? 'Copied!' : 'Copy'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    <div style={{ marginTop: '12px', paddingTop: '10px', borderTop: '1px solid #e9ecef' }}>
                      <label className="field-label" style={{ fontSize: '0.85em', marginBottom: '4px' }}>
                        Your Bank Transaction ID / Remarks (Optional)
                      </label>
                      <input
                        type="text"
                        className="input"
                        placeholder="e.g. Meezan Trx #12345678 or sender account title"
                        value={paymentRef}
                        onChange={(e) => setPaymentRef(e.target.value)}
                        style={{ background: '#fff', fontSize: '0.9em' }}
                      />
                      <span className="muted t-body-xs" style={{ display: 'block', marginTop: '3px' }}>
                        Helps our dispatch team verify your payment instantly before packing.
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Destination & Method Recap */}
              <div className="grid grid--2" style={{ marginTop: 'var(--space-md)', padding: 'var(--space-sm) 0', borderBottom: '1px solid var(--border-subtle, #eee)' }}>
                <div>
                  <span className="eyebrow">Deliver To:</span>
                  <p className="t-body-sm" style={{ margin: '4px 0 0' }}>
                    <strong>{form.full_name}</strong><br />
                    {form.line1}{form.line2 ? `, ${form.line2}` : ''}<br />
                    {form.city}, {form.country} {form.phone ? `· ${form.phone}` : ''}
                  </p>
                </div>
                <div>
                  <span className="eyebrow">Shipping Method:</span>
                  <p className="t-body-sm" style={{ margin: '4px 0 0' }}>
                    <strong>{quote?.shipping?.name || 'Standard Courier Delivery'}</strong><br />
                    {Number(quote?.shipping?.amount) === 0 ? 'Free Shipping' : money(quote?.shipping?.amount || 0, quote?.currency || 'PKR')}
                  </p>
                  {form.notes && (
                    <p className="hint" style={{ marginTop: '4px', fontSize: '0.85em' }}>
                      Notes: {form.notes}
                    </p>
                  )}
                </div>
              </div>

              {/* Items List */}
              <div className="ledger" style={{ marginTop: 'var(--space-md)' }}>
                {lines.map((line) => (
                  <div className="ledger-row" key={line.id} style={{ gridTemplateColumns: '1fr 140px 120px' }}>
                    <span>
                      <span className="tabular" style={{ display: 'block', fontWeight: 600 }}>{line.name}</span>
                      <span className="t-body-sm muted">
                        {line.specs?.unit === 'metre' || line.specs?.unit === 'meter'
                          ? `Cut length: ${line.quantity} metres`
                          : `Quantity: ${line.quantity} ${line.specs?.unit_label || 'units'}`}
                      </span>
                    </span>
                    <span className="tabular muted right">
                      {money(line.unit_price, line.currency || quote?.currency || 'PKR')}
                      {line.specs?.unit_label ? ` / ${line.specs.unit_label}` : ''}
                    </span>
                    <span className="tabular right">
                      {money(line.line_total, quote?.currency || 'PKR')}
                    </span>
                  </div>
                ))}
              </div>

              <div className="row" style={{ marginTop: 'var(--space-lg)', gap: 'var(--space-sm)' }}>
                <button className="btn btn--outline" type="button" onClick={() => setStep(2)}>
                  Back
                </button>
                <button
                  className="btn"
                  type="button"
                  onClick={submit}
                  disabled={busy || !quoteMatchesForm}
                >
                  {busy ? 'Placing your order…' : `Place Order — ${money(quote?.total || 0, quote?.currency || 'PKR')}`}
                </button>
              </div>
              {!quoteMatchesForm && <p className="field-help">Updating shipping rate for this address…</p>}
            </div>
          )}
        </div>

        {/* ORDER SUMMARY SIDEBAR */}
        <aside>
          <div className="panel">
            <div className="panel-head">
              <h2 style={{ margin: 0, fontSize: 'var(--title-lg)' }}>Order Summary</h2>
              <span className="eyebrow">{lines.length} item{lines.length === 1 ? '' : 's'}</span>
            </div>
            <QuoteTotals quote={quote} />
            <p className="field-help" style={{ marginTop: 'var(--space-md)' }}>
              Fast tracked delivery across all cities in Pakistan. All items inspected before packing.
            </p>
          </div>
        </aside>
      </div>
    </div>
  )
}
