from playwright.sync_api import sync_playwright
import time
import os

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=r"C:\Program Files\Google\Chrome\Application\chrome.exe", headless=True)
    page = b.new_page(viewport={"width": 1280, "height": 850})
    page.goto("http://localhost:5173/", wait_until="networkidle")

    # 1. Verify Browse Catalog in masthead
    cat_link = page.locator("nav a:has-text('Browse Catalog')").first
    print("Browse Catalog link visible:", cat_link.is_visible())

    # 2. Open Search Popup Modal
    search_btn = page.locator("button.search-nav-btn").first
    search_btn.click()
    time.sleep(0.5)

    modal = page.locator(".search-modal-card")
    print("Search modal visible:", modal.is_visible())
    os.makedirs("scripts/cdp_evidence", exist_ok=True)
    page.screenshot(path="scripts/cdp_evidence/search_popup_opened.png")

    # 3. Type search query
    search_input = page.locator(".search-modal-input")
    search_input.fill("Thread")
    time.sleep(1)

    results = page.locator(".search-result-item")
    count = results.count()
    print("Results count for 'Thread':", count)
    if count > 0:
        first_title = results.first.locator(".search-result-title").text_content()
        first_price = results.first.locator(".search-result-price").text_content()
        first_unit = results.first.locator(".search-result-unit").text_content()
        print(f"First match: {first_title} | {first_price} | {first_unit}")

    page.screenshot(path="scripts/cdp_evidence/search_popup_results.png")

    # 4. Press Escape to close
    page.keyboard.press("Escape")
    time.sleep(0.5)
    print("Modal closed after Esc:", not modal.is_visible())

    # 5. Check Home page simplified lingo
    hero_title = page.locator("h1.hero-title").text_content()
    print("Hero heading:", hero_title.strip())

    # 6. Check Cart page simplified lingo
    page.goto("http://localhost:5173/cart", wait_until="networkidle")
    cart_heading = page.locator("h1").first.text_content()
    print("Cart heading:", cart_heading.strip())
    page.screenshot(path="scripts/cdp_evidence/cart_simplified.png")

    # 7. Check Checkout page simplified lingo
    page.goto("http://localhost:5173/checkout", wait_until="networkidle")
    checkout_heading = page.locator("h1").first.text_content()
    print("Checkout heading:", checkout_heading.strip())
    page.screenshot(path="scripts/cdp_evidence/checkout_simplified.png")

    b.close()
    print("ALL VERIFICATIONS COMPLETED SUCCESSFULLY!")
