import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../services/api.js'
import { formatUnit, money } from '../lib/format.js'

export function SearchModal({ isOpen, onClose }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState([])
  const [loading, setLoading] = useState(false)
  const inputRef = useRef(null)
  const navigate = useNavigate()

  useEffect(() => {
    if (isOpen) {
      setQuery('')
      setResults([])
      setTimeout(() => inputRef.current?.focus(), 50)
    }
  }, [isOpen])

  // Handle escape key to close
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && isOpen) {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose])

  // Live search query with debounce
  useEffect(() => {
    const q = query.trim()
    if (!q) {
      setResults([])
      setLoading(false)
      return
    }

    setLoading(true)
    const timer = setTimeout(() => {
      api.get(`/products?q=${encodeURIComponent(q)}&per_page=8`)
        .then(({ data }) => {
          setResults(data.products || [])
        })
        .catch(() => setResults([]))
        .finally(() => setLoading(false))
    }, 200)

    return () => clearTimeout(timer)
  }, [query])

  if (!isOpen) return null

  const handleSelectProduct = (slug) => {
    onClose()
    navigate(`/product/${slug}`)
  }

  const handleViewAll = (e) => {
    e.preventDefault()
    onClose()
    navigate(`/shop?q=${encodeURIComponent(query.trim())}`)
  }

  const popularSearches = [
    'Cotton Thread',
    'Elastic Band',
    'Tailor Shears',
    'Machine Needles',
    'Buttons',
    'Silk Ribbon'
  ]

  return (
    <div className="search-modal-backdrop" onClick={onClose}>
      <div className="search-modal-card" onClick={(e) => e.stopPropagation()}>
        {/* Search Input Bar */}
        <div className="search-modal-header">
          <svg className="search-icon-svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="8"></circle>
            <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
          </svg>
          <input
            ref={inputRef}
            type="text"
            className="search-modal-input"
            placeholder="Search products by name, material, or category..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && query.trim()) {
                handleViewAll(e)
              }
            }}
          />
          {query && (
            <button
              type="button"
              className="search-modal-clear"
              onClick={() => { setQuery(''); inputRef.current?.focus() }}
              title="Clear search"
            >
              ✕
            </button>
          )}
          <button
            type="button"
            className="search-modal-close"
            onClick={onClose}
            title="Close (Esc)"
          >
            Esc
          </button>
        </div>

        {/* Search Results Area */}
        <div className="search-modal-body">
          {loading && (
            <div className="search-modal-loading">
              <span className="search-spinner" />
              <span>Searching catalog...</span>
            </div>
          )}

          {!loading && query.trim() && results.length > 0 && (
            <div className="search-results-list">
              <div className="search-results-header">
                <span>Matching Products ({results.length})</span>
                <button type="button" onClick={handleViewAll} className="search-view-all-link">
                  View all results &rarr;
                </button>
              </div>
              {results.map((product) => (
                <div
                  key={product.id}
                  className="search-result-item"
                  onClick={() => handleSelectProduct(product.slug)}
                >
                  <div className="search-result-thumb">
                    {product.image_url ? (
                      <img src={product.image_url} alt={product.name} />
                    ) : (
                      <div className="search-result-placeholder">ITEM</div>
                    )}
                  </div>
                  <div className="search-result-info">
                    <div className="search-result-title">{product.name}</div>
                    <div className="search-result-meta">
                      <span className="search-result-cat">{product.category?.name || product.category_name || 'Sewing Material'}</span>
                      {product.stock > 0 ? (
                        <span className="search-result-stock in-stock">In Stock ({product.stock} {formatUnit(product.unit)})</span>
                      ) : (
                        <span className="search-result-stock out-of-stock">Out of Stock</span>
                      )}
                    </div>
                  </div>
                  <div className="search-result-price-box">
                    <div className="search-result-price">{money(product.price, product.currency || 'PKR')}</div>
                    <div className="search-result-unit">per {formatUnit(product.unit)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {!loading && query.trim() && results.length === 0 && (
            <div className="search-no-results">
              <div className="search-no-results-icon">🔍</div>
              <h4>No products found for &ldquo;{query}&rdquo;</h4>
              <p className="muted t-body-sm">
                Try checking the spelling, or search for common terms like threads, scissors, pins, or buttons.
              </p>
            </div>
          )}

          {!query.trim() && (
            <div className="search-suggestions-box">
              <span className="search-suggestions-title">Popular Searches</span>
              <div className="search-chips">
                {popularSearches.map((item) => (
                  <button
                    key={item}
                    type="button"
                    className="search-chip"
                    onClick={() => setQuery(item)}
                  >
                    {item}
                  </button>
                ))}
              </div>
              <div className="search-hint">
                <span>Tip: Press <strong>Esc</strong> to close or <strong>Enter</strong> to search the entire catalog.</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
