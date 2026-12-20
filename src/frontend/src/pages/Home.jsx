import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../services/api.js'
import { ClothCard } from '../components/ClothCard.jsx'

const DISCIPLINE = [
  { idx: '01', title: 'Top-quality threads', tone: 'moss' },
  { idx: '02', title: 'Professional scissors & blades', tone: 'saddle' },
  { idx: '03', title: 'Ready in stock for delivery', tone: 'night' },
]

const CHAPTERS = [
  { slug: 'elastic', idx: '01', kicker: 'Category 1', title: 'Elastic & Waistbands', teaser: '1" & 1¼" braided and striped rolls in white and colorful.', cta: 'Shop Elastic', banner: '/wp-content/uploads/branding/hero_1.webp' },
  { slug: 'chalk', idx: '02', kicker: 'Category 2', title: "Tailor's Chalk", teaser: 'Dual-color square crayons and solid RBY marking chalk boxes.', cta: 'Shop Chalk', banner: '/wp-content/uploads/branding/hero_2.webp' },
  { slug: 'needle', idx: '03', kicker: 'Category 3', title: 'Machine Sewing Needles', teaser: 'Organ, Orange, Rocket and Pigeon needles in sizes 14, 16 & 18.', cta: 'Shop Needles', banner: '/wp-content/uploads/branding/hero_3.webp' },
  { slug: 'collar', idx: '04', kicker: 'Category 4', title: 'Collar & Interlining', teaser: 'Madina, New Madina and Anarkali fused collars in 2½" & 3" widths.', cta: 'Shop Collars', banner: '/wp-content/uploads/branding/hero_4.webp' },
  { slug: 'ribbon', idx: '05', kicker: 'Category 5', title: 'Ribbons & Trims', teaser: 'Satin ribbon rolls in 11 vibrant solid colors.', cta: 'Shop Ribbons', banner: '/wp-content/uploads/branding/hero_5.webp' },
  { slug: 'ban', idx: '06', kicker: 'Category 6', title: 'Ban & Bain Interlining', teaser: 'Anarkali and Madina fused ban packs in 1" & 1¼" widths.', cta: 'Shop Ban', banner: '/wp-content/uploads/branding/hero_6.webp' },
  { slug: 'stud-button', idx: '07', kicker: 'Category 7', title: 'Stud Buttons', teaser: 'Lion Model 999 rustproof spring press studs in packets & boxes.', cta: 'Shop Studs', banner: '/wp-content/uploads/branding/hero_7.webp' },
  { slug: 'measuring-tape', idx: '08', kicker: 'Category 8', title: 'Measuring Tapes', teaser: '60" / 150 cm T.S Delux & Butterfly tailoring tapes.', cta: 'Shop Tapes', banner: '/wp-content/uploads/branding/hero_8.webp' },
]

/**
 * Storefront home: hero, category tiles and featured products are driven by
 * the catalogue API; editorial blocks stay short so imagery leads.
 */
export function Home() {
  const [featured, setFeatured] = useState([])
  const [categoryImages, setCategoryImages] = useState({})
  const [categories, setCategories] = useState([])
  const [settings, setSettings] = useState({})
  const [featuredError, setFeaturedError] = useState(false)
  const [heroSlide, setHeroSlide] = useState(0)

  const HERO_SLIDES = [
    '/wp-content/uploads/branding/hero_1.webp',
    '/wp-content/uploads/branding/hero_2.webp',
    '/wp-content/uploads/branding/hero_3.webp',
    '/wp-content/uploads/branding/hero_4.webp',
    '/wp-content/uploads/branding/hero_5.webp',
    '/wp-content/uploads/branding/hero_6.webp',
    '/wp-content/uploads/branding/hero_7.webp',
    '/wp-content/uploads/branding/hero_8.webp',
  ]

  useEffect(() => {
    const timer = setInterval(() => {
      setHeroSlide((s) => (s + 1) % HERO_SLIDES.length)
    }, 4500)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    let cancelled = false

    async function loadCatalogue() {
      try {
        const [catalogue, cats, sets] = await Promise.all([
          api.get('/products?per_page=24'),
          api.get('/categories'),
          api.get('/settings'),
        ])
        if (cancelled) return

        const products = catalogue.data.products || []
        const threads = products.filter((p) => p.category === 'threads')
        setFeatured((threads.length >= 4 ? threads : products).slice(0, 4))
        setFeaturedError(false)

        const images = {}
        for (const p of products) {
          const slug = p.category
          if (slug && p.image_url && !images[slug]) {
            images[slug] = p.image_url
          }
        }
        setCategoryImages(images)
        setCategories(cats.data.categories || [])
        setSettings(sets.data.settings || {})
      } catch {
        if (!cancelled) {
          setFeatured([])
          setFeaturedError(true)
        }
      }
    }

    loadCatalogue()
    return () => { cancelled = true }
  }, [])

  const setting = (key, fallback) => (settings[key] === undefined || settings[key] === '' ? fallback : settings[key])
  const customHero = setting('home.hero.image', '')
  const heroImage = customHero || HERO_SLIDES[heroSlide]

  const chapters = useMemo(
    () => CHAPTERS.map((c) => ({ ...c, image: c.banner || categoryImages[c.slug] || featured.find((p) => p.category === c.slug)?.image_url })),
    [categoryImages, featured],
  )

  return (
    <>
      <section className="wrap hero hero--visual">
        <div className="hero-copy">
          <p className="eyebrow eyebrow--accent">{setting('home.hero.eyebrow', 'Buttonwalay — Sewing Materials & Accessories')}</p>
          <h1 className="hero-title">{setting('home.hero.heading', 'Quality sewing materials, threads & tailoring tools.')}</h1>
          <p className="hero-lede">{setting('home.hero.subheading', 'Premium threads, elastics, buttons, needles and tailor scissors delivered nationwide across Pakistan.')}</p>
          <div className="hero-actions">
            <Link className="btn btn--saddle" to="/shop">Browse Catalog</Link>
            <Link className="btn btn--outline" to="/shop?category=thread">Shop Threads</Link>
          </div>
          <div className="hero-foot">
            <span>Shipping</span>
            <span className="t-body-sm hero-foot-note">
              {setting('home.hero.note', 'Fast dispatch & reliable delivery across Pakistan')}
            </span>
          </div>
        </div>

        <div className="hero-media" style={{ position: 'relative', aspectRatio: '16 / 9', overflow: 'hidden', background: '#fafaf7' }}>
          {heroImage
            ? <img src={heroImage} alt="Featured products from Buttonwalay" style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
            : <div className="hero-media-placeholder" aria-hidden="true" />}
          {!customHero && (
            <div style={{ position: 'absolute', bottom: '14px', left: '50%', transform: 'translateX(-50%)', display: 'flex', gap: '8px', background: 'rgba(26,26,26,0.55)', padding: '6px 10px', borderRadius: '999px' }}>
              {HERO_SLIDES.map((src, idx) => (
                <button
                  key={src}
                  type="button"
                  aria-label={`Show hero image ${idx + 1}`}
                  onClick={() => setHeroSlide(idx)}
                  style={{
                    width: '8px',
                    height: '8px',
                    borderRadius: '50%',
                    border: 'none',
                    padding: 0,
                    cursor: 'pointer',
                    background: heroSlide === idx ? '#ffffff' : 'rgba(255,255,255,0.45)',
                  }}
                />
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="wrap section">
        <div className="section-head">
          <div>
            <p className="eyebrow eyebrow--accent">Categories</p>
            <h2>Shop by Category</h2>
          </div>
          <Link className="btn btn--outline btn-sm" to="/shop">View All Products</Link>
        </div>

        <div className="cat-grid cat-grid--visual">
          {chapters.map((c) => (
            <Link key={c.slug} className="cat-card cat-card--visual" to={`/shop?category=${c.slug}`}>
              <div className="cat-card__media" style={{ aspectRatio: '16 / 9', background: '#fafaf7' }}>
                {c.image
                  ? <img src={c.image} alt={c.title} loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
                  : <div className="cat-card__placeholder" aria-hidden="true" />}
              </div>
              <div className="cat-card__body">
                <div className="idx">
                  <span>{c.idx} / 04</span>
                  <span className="cat-kicker">{c.kicker}</span>
                </div>
                <h3 className="name">{c.title}</h3>
                <p className="cat-teaser">{c.teaser}</p>
                <span className="cta">{c.cta} →</span>
              </div>
            </Link>
          ))}
        </div>
      </section>

      <section className="wrap section section--band">
        <div className="section-head">
          <div>
            <p className="eyebrow eyebrow--accent">Featured Items</p>
            <h2>Best Selling Products</h2>
          </div>
          <Link className="link-u link-u--accent" to="/shop">Browse all products &rarr;</Link>
        </div>

        {featured.length === 0 ? (
          <p className="empty">
            {featuredError
              ? 'Could not load featured products. Check the API connection and refresh.'
              : 'Loading featured products…'}
          </p>
        ) : (
          <div className="cloth-grid cloth-grid--home">
            {featured.map((p) => <ClothCard key={p.id} product={p} compact />)}
          </div>
        )}
      </section>

      <section className="wrap section section--tight">
        <div
          style={{
            position: 'relative',
            borderRadius: '2px',
            overflow: 'hidden',
            backgroundColor: '#1c1a17',
            color: '#fafaf7',
            minHeight: '260px',
            display: 'flex',
            alignItems: 'center',
            backgroundImage: 'linear-gradient(90deg, rgba(28, 26, 23, 0.92) 0%, rgba(28, 26, 23, 0.65) 55%, rgba(28, 26, 23, 0.25) 100%), url(/wp-content/uploads/branding/banner.jpg)',
            backgroundSize: 'cover',
            backgroundPosition: 'center',
            padding: 'var(--space-lg) var(--space-xl)',
          }}
        >
          <div style={{ maxWidth: '520px' }}>
            <p className="eyebrow" style={{ color: '#f3ebe0', marginBottom: '0.5rem' }}>Tailor&apos;s Workbench</p>
            <h2 style={{ color: '#fafaf7', marginBottom: '0.75rem' }}>Stocked for Boutiques, Tailors &amp; Home Makers</h2>
            <p className="t-body-md" style={{ color: '#e8e6e0', marginBottom: '1.25rem' }}>
              From Kohinoor 10-spool thread boxes and dual-tone tailor chalks to Madina collars, needles, and braided elastics — dispatched nationwide.
            </p>
            <Link className="btn btn--accent" to="/shop">Explore Full Catalog &rarr;</Link>
          </div>
        </div>
      </section>

      <section className="wrap section section--tight">
        <div className="discipline-strip">
          {DISCIPLINE.map((d) => (
            <div key={d.idx} className={`discipline-pill discipline-pill--${d.tone}`}>
              <span className="idx">{d.idx}</span>
              <span>{d.title}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="wrap section">
        <div className="panel panel--accent">
          <div className="grid grid--split">
            <div>
              <p className="eyebrow eyebrow--accent">{setting('correspondence.heading', 'Updates & Offers')}</p>
              <h2 style={{ marginTop: 'var(--space-sm)' }}>Get Restock &amp; Sale Alerts</h2>
              <p className="lede-sm">
                {setting('correspondence.body', 'Subscribe for notifications about new stock, discounts, and latest tailoring tools.')}
              </p>
            </div>
            <div>
              <form className="newsletter-form" onSubmit={(e) => e.preventDefault()}>
                <div className="field grow" style={{ marginBottom: 0 }}>
                  <label htmlFor="home-email">Your Email Address</label>
                  <input id="home-email" type="email" placeholder="e.g. name@example.com" />
                </div>
                <button className="btn btn--saddle" type="submit">Subscribe</button>
              </form>
            </div>
          </div>
        </div>
      </section>

      {categories.length > 0 && (
        <section className="wrap section--tight">
          <div className="row row--between">
            <span className="eyebrow">All Categories</span>
            <div className="row chapter-links">
              {categories.map((c) => (
                <Link key={c.slug} className="chapter-link" to={`/shop?category=${c.slug}`}>
                  {c.name} <span className="tabular">({c.product_count})</span>
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}
    </>
  )
}
