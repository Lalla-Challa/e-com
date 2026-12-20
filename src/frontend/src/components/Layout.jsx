import { useEffect, useState } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { useCart, useAuth } from '../stores/store.js'
import { api } from '../services/api.js'
import { AdminNav } from './AdminNav.jsx'
import { SearchModal } from './SearchModal.jsx'

/**
 * The house shell: announcement strip, centred typographic wordmark between
 * two navigation groups, a ledger footer, and the mobile drawer.
 *
 * Automatically separates Storefront and Admin Console layouts so administrators
 * enjoy a full ERP/CRM workspace without storefront clutter.
 */
export function Layout({ children }) {
  const itemCount = useCart((s) => s.itemCount)
  const refreshCart = useCart((s) => s.refresh)
  const user = useAuth((s) => s.user)
  const initAuth = useAuth((s) => s.init)
  const [categories, setCategories] = useState([])
  const [cmsPages, setCmsPages] = useState([])
  const [settings, setSettings] = useState({})
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [isSearchOpen, setIsSearchOpen] = useState(false)
  const location = useLocation()

  useEffect(() => {
    initAuth()
    refreshCart()
    // Best effort: the storefront still renders if the CMS endpoints are down.
    api.get('/pages').then(({ data }) => setCmsPages(data.pages || [])).catch(() => {})
    api.get('/settings').then(({ data }) => setSettings(data.settings || {})).catch(() => {})
    api.get('/categories').then(({ data }) => setCategories(data.categories || [])).catch(() => {})
  }, [initAuth, refreshCart])

  useEffect(() => { setDrawerOpen(false) }, [location.pathname, location.search])

  const setting = (key, fallback) => (settings[key] === undefined || settings[key] === '' ? fallback : settings[key])
  const announcement = Number(settings['announcement.enabled'] ?? 1) ? setting('announcement.text', '') : ''
  const storeName = setting('store.name', 'Buttonwalay')
  const tagline = setting('store.tagline', 'Threads, elastic, needles and sharpenable steel for people who sew.')
  const address = setting('store.address', 'Rye Lane Works, London / Dispatched worldwide')

  const CHAPTER_ORDER = ['threads', 'elastic-lace', 'needles-pins', 'scissors-cutters']
  const shopLinks = [...categories]
    .sort((a, b) => {
      const ai = CHAPTER_ORDER.indexOf(a.slug)
      const bi = CHAPTER_ORDER.indexOf(b.slug)
      return (ai === -1 ? CHAPTER_ORDER.length : ai) - (bi === -1 ? CHAPTER_ORDER.length : bi) || a.name.localeCompare(b.name)
    })
    .slice(0, 3)

  const housePage = cmsPages.find((p) => p.slug === 'about')
  const glossaryPage = cmsPages.find((p) => p.slug === 'notions-glossary')

  const navClass = ({ isActive }) => `nav-link${isActive ? ' is-active' : ''}`
  const isAdmin = user?.role === 'admin'
  const isAdminRoute = location.pathname.startsWith('/admin')

  // Dedicated Admin layout
  if (isAdminRoute) {
    return (
      <div className="admin-shell" style={{ minHeight: '100vh', background: 'var(--canvas)' }}>
        {location.pathname !== '/admin' && <AdminNav />}
        <main className="admin-main" style={{ paddingBottom: '4rem' }}>
          {children}
        </main>
      </div>
    )
  }

  // Decluttered Storefront layout
  return (
    <div className="shell">
      {isAdmin && (
        <aside className="admin-storefront-banner" aria-label="Administrator mode">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <span className="status-dot"></span>
            <span>Store Admin Mode: Signed in as <strong>{user.full_name || user.email}</strong></span>
          </div>
          <div>
            <Link to="/admin" className="admin-banner-link">
              Open Admin Console &rarr;
            </Link>
          </div>
        </aside>
      )}

      {announcement && (
        <aside className="announce" aria-label="Announcement">
          <p>{announcement}</p>
        </aside>
      )}

      <header className="masthead">
        <div className="masthead-inner">
          <nav className="masthead-nav" aria-label="Catalogue">
            <NavLink to="/shop" className={navClass}>
              Browse Catalog
            </NavLink>
            {shopLinks.map((c) => (
              <NavLink key={c.slug} to={`/shop?category=${c.slug}`} className={navClass}>
                {c.name}
              </NavLink>
            ))}
            <NavLink to="/page/about" className={navClass}>
              About
            </NavLink>
          </nav>

          <button
            className="masthead-toggle"
            aria-expanded={drawerOpen}
            onClick={() => setDrawerOpen((open) => !open)}
          >
            {drawerOpen ? 'Close' : 'Menu'}
          </button>

          <Link to="/" className="wordmark" aria-label={`${storeName} — home`} style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '4px 0' }}>
            <img
              src="/wp-content/uploads/branding/logo.jpg"
              alt={storeName}
              style={{ height: '54px', width: 'auto', objectFit: 'contain', display: 'block' }}
            />
          </Link>

          <div className="masthead-nav masthead-nav--end">
            <button
              type="button"
              className="nav-link search-nav-btn"
              onClick={() => setIsSearchOpen(true)}
              style={{ background: 'none', border: 'none', cursor: 'pointer', font: 'inherit', display: 'inline-flex', alignItems: 'center', gap: '0.35rem', color: 'inherit', padding: 0 }}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="11" cy="11" r="8"></circle>
                <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
              </svg>
              Search
            </button>
            <NavLink to={user ? '/account' : '/auth'} className={navClass}>
              {user ? user.full_name?.split(' ')[0] || 'Account' : 'Sign in'}
            </NavLink>
            <NavLink to="/cart" className="nav-link bag-link">
              Cart
              {itemCount > 0 && <span className="bag-count">{itemCount}</span>}
            </NavLink>
          </div>

          {/* Compact actions visible on Tablet & Mobile (<= 1024px) */}
          <div className="masthead-mobile-actions">
            <button
              type="button"
              className="mobile-icon-btn"
              onClick={() => setIsSearchOpen(true)}
              aria-label="Search products"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="11" cy="11" r="8"></circle>
                <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
              </svg>
            </button>
            <NavLink to="/cart" className="mobile-icon-btn" aria-label="Shopping cart">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="9" cy="21" r="1"></circle>
                <circle cx="20" cy="21" r="1"></circle>
                <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"></path>
              </svg>
              {itemCount > 0 && <span className="bag-count">{itemCount}</span>}
            </NavLink>
          </div>
        </div>

        {drawerOpen && (
          <div className="drawer is-open">
            <ul>
              <li><Link to="/shop">Browse Catalog</Link></li>
              <li>
                <button
                  type="button"
                  onClick={() => { setDrawerOpen(false); setIsSearchOpen(true) }}
                  style={{ background: 'none', border: 'none', padding: 0, font: 'inherit', color: 'inherit', cursor: 'pointer', width: '100%', textAlign: 'left', display: 'flex', alignItems: 'center', gap: '0.5rem' }}
                >
                  <span>🔍 Search Products...</span>
                </button>
              </li>
              {shopLinks.map((c) => (
                <li key={c.slug}><Link to={`/shop?category=${c.slug}`}>{c.name}</Link></li>
              ))}
              {housePage && <li><Link to={`/page/${housePage.slug}`}>{housePage.title}</Link></li>}
              {glossaryPage && <li><Link to={`/page/${glossaryPage.slug}`}>{glossaryPage.title}</Link></li>}
              <li><Link to="/reviews">Customer Reviews</Link></li>
              <li><Link to={user ? '/account' : '/auth'}>{user ? 'Account' : 'Sign in'}</Link></li>
              <li><Link to="/cart">Shopping Cart ({itemCount})</Link></li>
              {isAdmin && (
                <li style={{ borderTop: '1px solid var(--hairline)', marginTop: '0.5rem', paddingTop: '0.5rem' }}>
                  <Link to="/admin" style={{ color: 'var(--saddle)', fontWeight: 600 }}>&rarr; Admin Console</Link>
                </li>
              )}
            </ul>
          </div>
        )}
      </header>

      <main className="site-main">{children}</main>

      <SearchModal isOpen={isSearchOpen} onClose={() => setIsSearchOpen(false)} />

      <footer className="foot">
        <div className="wrap">
          <div className="foot-grid">
            <div className="foot-col">
              <p className="foot-brand">Buttonwalay</p>
              <p className="foot-note">{tagline}</p>
              <p className="foot-note">{address}</p>
            </div>

            <div className="foot-col">
              <h4>Catalogue</h4>
              <ul>
                <li><Link to="/shop">All Products</Link></li>
                {shopLinks.map((c) => (
                  <li key={c.slug}><Link to={`/shop?category=${c.slug}`}>{c.name}</Link></li>
                ))}
              </ul>
            </div>

            <div className="foot-col">
              <h4>Customer Care</h4>
              <ul>
                <li><Link to="/account">My Account</Link></li>
                <li><Link to="/returns">Returns &amp; Exchanges</Link></li>
                {glossaryPage && <li><Link to={`/page/${glossaryPage.slug}`}>{glossaryPage.title}</Link></li>}
                <li><Link to="/reviews">Verified Reviews</Link></li>
              </ul>
            </div>
          </div>

          <div className="foot-bar">
            <span>&copy; {new Date().getFullYear()} {storeName} &middot; All rights reserved.</span>
            <span>Passive headless e-commerce engine</span>
          </div>
        </div>
      </footer>

      {!isAdminRoute && (
        <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
          <NavLink to="/" end className={({ isActive }) => `mobile-tab${isActive ? ' is-active' : ''}`}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path>
              <polyline points="9 22 9 12 15 12 15 22"></polyline>
            </svg>
            <span>Home</span>
          </NavLink>
          <NavLink to="/shop" className={({ isActive }) => `mobile-tab${isActive ? ' is-active' : ''}`}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="3" width="7" height="7"></rect>
              <rect x="14" y="3" width="7" height="7"></rect>
              <rect x="14" y="14" width="7" height="7"></rect>
              <rect x="3" y="14" width="7" height="7"></rect>
            </svg>
            <span>Catalog</span>
          </NavLink>
          <button type="button" className="mobile-tab" onClick={() => setIsSearchOpen(true)}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="8"></circle>
              <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
            </svg>
            <span>Search</span>
          </button>
          <NavLink to="/cart" className={({ isActive }) => `mobile-tab${isActive ? ' is-active' : ''}`}>
            <span style={{ position: 'relative', display: 'inline-flex' }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="9" cy="21" r="1"></circle>
                <circle cx="20" cy="21" r="1"></circle>
                <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"></path>
              </svg>
              {itemCount > 0 && <span className="mobile-tab-badge">{itemCount}</span>}
            </span>
            <span>Cart</span>
          </NavLink>
          <NavLink to={user ? '/account' : '/auth'} className={({ isActive }) => `mobile-tab${isActive ? ' is-active' : ''}`}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
              <circle cx="12" cy="7" r="4"></circle>
            </svg>
            <span>{user ? 'Account' : 'Sign in'}</span>
          </NavLink>
        </nav>
      )}
    </div>
  )
}
