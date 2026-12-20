from playwright.sync_api import sync_playwright
import time

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=r"C:\Program Files\Google\Chrome\Application\chrome.exe", headless=True)
    page = b.new_page(viewport={"width": 1280, "height": 850})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(f"CONSOLE {m.type}: {m.text}") if m.type == "error" else None)

    page.goto("http://localhost:5173/shop", wait_until="networkidle")
    page.locator(".cloth-card").first.click()
    page.wait_for_load_state("networkidle")
    page.locator(".pdp-actions button").first.click()
    time.sleep(1)
    page.goto("http://localhost:5173/checkout", wait_until="networkidle")

    # Step 1
    page.locator("#f-email").fill("test_err@example.com")
    page.locator("form button").first.click()
    time.sleep(1)

    # Step 2
    page.locator("input[placeholder*='name'], input[id*='name']").first.fill("Fatima Ali")
    page.locator("input[placeholder*='address'], input[id*='line1']").first.fill("House 12, Block 4, Clifton")
    page.locator("input[placeholder*='city'], input[id*='city']").first.fill("Karachi")
    page.locator("input[placeholder*='postal'], input[id*='postal']").first.fill("75600")

    page.locator("form button:has-text('Continue')").first.click()
    time.sleep(1.5)

    btn = page.locator("button:has-text('Confirm')").first
    print("Clicking button:", btn.text_content())
    btn.click()
    time.sleep(3)

    print("Errors captured:", errors)
    print("Body snippet:", page.locator("body").inner_html()[:400])
    b.close()
