import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../stores/store.js'

export function AdminNav({ currentTab, onTabChange }) {
  const user = useAuth((s) => s.user)
  const location = useLocation()
  const path = location.pathname

  const isLinkActive = (to) => {
    if (to.includes('?tab=')) {
      const tabParam = new URLSearchParams(to.split('?')[1]).get('tab')
      return path === '/admin' && currentTab === tabParam
    }
    return path === to
  }

  return (
    <header className="admin-header-bar">
      <div className="admin-top-strip">
        <div className="admin-brand">
          <Link to="/admin" className="admin-logo">
            <span className="admin-badge">ERP &bull; CRM</span>
            <span className="admin-title">Buttonwalay Admin Dashboard</span>
          </Link>
        </div>
        <div className="admin-user-actions">
          <span className="admin-user-pill">
            <span className="status-dot"></span>
            {user?.full_name || 'Administrator'} ({user?.email})
          </span>
          <Link to="/" className="btn-storefront-link" target="_blank" rel="noreferrer">
            <span>&larr; View Storefront</span>
          </Link>
        </div>
      </div>

      <nav className="admin-subnav" aria-label="Admin Navigation">
        <div className="admin-subnav-group">
          <span className="nav-group-title">Core</span>
          <Link
            to="/admin"
            className={`admin-nav-item ${path === '/admin' && (!currentTab || currentTab === 'overview') ? 'is-active' : ''}`}
            onClick={() => onTabChange && onTabChange('overview')}
          >
            Dashboard
          </Link>
        </div>

        <div className="admin-subnav-group">
          <span className="nav-group-title">Catalog &amp; Stock</span>
          <Link
            to="/admin?tab=products"
            className={`admin-nav-item ${path === '/admin' && currentTab === 'products' ? 'is-active' : ''}`}
            onClick={() => onTabChange && onTabChange('products')}
          >
            Products
          </Link>
          <Link
            to="/admin?tab=inventory"
            className={`admin-nav-item ${path === '/admin' && currentTab === 'inventory' ? 'is-active' : ''}`}
            onClick={() => onTabChange && onTabChange('inventory')}
          >
            Inventory Ledger
          </Link>
          <Link
            to="/admin/attributes"
            className={`admin-nav-item ${isLinkActive('/admin/attributes') ? 'is-active' : ''}`}
          >
            Attributes
          </Link>
        </div>

        <div className="admin-subnav-group">
          <span className="nav-group-title">Sales &amp; Orders</span>
          <Link
            to="/admin?tab=orders"
            className={`admin-nav-item ${path === '/admin' && currentTab === 'orders' ? 'is-active' : ''}`}
            onClick={() => onTabChange && onTabChange('orders')}
          >
            Orders
          </Link>
          <Link
            to="/admin/invoices"
            className={`admin-nav-item ${isLinkActive('/admin/invoices') ? 'is-active' : ''}`}
          >
            Invoices
          </Link>
          <Link
            to="/admin/returns"
            className={`admin-nav-item ${isLinkActive('/admin/returns') ? 'is-active' : ''}`}
          >
            Returns (RMA)
          </Link>
          <Link
            to="/admin/purchase-orders"
            className={`admin-nav-item ${isLinkActive('/admin/purchase-orders') ? 'is-active' : ''}`}
          >
            Purchase Orders
          </Link>
        </div>

        <div className="admin-subnav-group">
          <span className="nav-group-title">CRM &amp; Marketing</span>
          <Link
            to="/admin?tab=customers"
            className={`admin-nav-item ${path === '/admin' && currentTab === 'customers' ? 'is-active' : ''}`}
            onClick={() => onTabChange && onTabChange('customers')}
          >
            Customers
          </Link>
          <Link
            to="/admin/customers"
            className={`admin-nav-item ${isLinkActive('/admin/customers') ? 'is-active' : ''}`}
          >
            Groups &amp; Loyalty
          </Link>
          <Link
            to="/admin/promotions"
            className={`admin-nav-item ${isLinkActive('/admin/promotions') ? 'is-active' : ''}`}
          >
            Promotions
          </Link>
          <Link
            to="/admin?tab=coupons"
            className={`admin-nav-item ${path === '/admin' && currentTab === 'coupons' ? 'is-active' : ''}`}
            onClick={() => onTabChange && onTabChange('coupons')}
          >
            Coupons
          </Link>
        </div>

        <div className="admin-subnav-group">
          <span className="nav-group-title">Settings</span>
          <Link
            to="/admin/tax"
            className={`admin-nav-item ${isLinkActive('/admin/tax') ? 'is-active' : ''}`}
          >
            Tax
          </Link>
          <Link
            to="/admin/shipping"
            className={`admin-nav-item ${isLinkActive('/admin/shipping') ? 'is-active' : ''}`}
          >
            Shipping
          </Link>
          <Link
            to="/admin/payments"
            className={`admin-nav-item ${isLinkActive('/admin/payments') ? 'is-active' : ''}`}
          >
            Payments (COD/Bank)
          </Link>
          <Link
            to="/admin/email"
            className={`admin-nav-item ${isLinkActive('/admin/email') ? 'is-active' : ''}`}
          >
            Email &amp; Outbox
          </Link>
          <Link
            to="/admin/currencies"
            className={`admin-nav-item ${isLinkActive('/admin/currencies') ? 'is-active' : ''}`}
          >
            Currencies
          </Link>
          <Link
            to="/admin/roles"
            className={`admin-nav-item ${isLinkActive('/admin/roles') ? 'is-active' : ''}`}
          >
            Roles &amp; RBAC
          </Link>
          <Link
            to="/admin?tab=cms"
            className={`admin-nav-item ${path === '/admin' && currentTab === 'cms' ? 'is-active' : ''}`}
            onClick={() => onTabChange && onTabChange('cms')}
          >
            CMS &amp; Settings
          </Link>
        </div>
      </nav>
    </header>
  )
}
