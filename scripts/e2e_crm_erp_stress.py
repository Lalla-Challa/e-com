#!/usr/bin/env python3
"""
e2e_crm_erp_stress.py — Comprehensive E2E Testing and Stress Testing Suite
Covering:
  1. Auth & RBAC Security Governance
  2. CRM (Customer Directory, Profiles, Addresses, Groups, Loyalty, Wishlist)
  3. ERP & Inventory (Stock adjustments, Ledger audit, Boundary limits, Purchase Orders)
  4. Billing & Orders (Currencies, Tax, Shipping, Checkout, Invoicing, Fulfillment, Returns/RMA)
  5. Stress Testing (High-concurrency inventory race conditions, ACID row-locking, Throughput/Latency benchmark)
"""

import sys
import time
import uuid
import json
import statistics
from concurrent.futures import ThreadPoolExecutor, as_completed
import requests

BASE_URL = "http://localhost:8081"
API = f"{BASE_URL}/wp-content/plugins/app-core/api"
ORIGIN = "http://localhost:5173"

ADMIN_EMAIL = "admin@appstore.test"
ADMIN_PASS = "admin-pass-123"

# Colors for terminal reporting
GREEN = "\033[92m"
RED = "\033[91m"
YELLOW = "\033[93m"
CYAN = "\033[96m"
BOLD = "\033[1m"
RESET = "\033[0m"

PASS_COUNT = 0
FAIL_COUNT = 0
FAILURES = []

def report(name, ok, msg=""):
    global PASS_COUNT, FAIL_COUNT
    if ok:
        PASS_COUNT += 1
        print(f"  {GREEN}[PASS]{RESET} {name} {f'({msg})' if msg else ''}")
    else:
        FAIL_COUNT += 1
        FAILURES.append(f"{name}: {msg}")
        print(f"  {RED}[FAIL]{RESET} {name} — {msg}")

def section(title):
    print(f"\n{BOLD}{CYAN}=== {title} ==={RESET}")

def unsecure_cookies_hook(response, *args, **kwargs):
    for c in response.cookies:
        c.secure = False

def create_session():
    s = requests.Session()
    s.hooks['response'].append(unsecure_cookies_hook)
    s.headers.update({
        "Origin": ORIGIN,
        "Content-Type": "application/json",
        "Accept": "application/json",
    })
    return s

def configure_auth(session):
    for c in session.cookies:
        c.secure = False
    token = session.cookies.get("access_token")
    if token:
        session.headers["Authorization"] = f"Bearer {token}"

def login(session, email, password):
    res = session.post(f"{API}/auth.php?action=login", json={"email": email, "password": password})
    configure_auth(session)
    return res

def register(session, email, password, full_name):
    res = session.post(f"{API}/auth.php?action=register", json={
        "email": email,
        "password": password,
        "full_name": full_name
    })
    configure_auth(session)
    return res

# ==============================================================================
# MAIN TEST SUITE
# ==============================================================================
def main():
    print(f"{BOLD}Starting E2E CRM, ERP & Stress Test Suite against {BASE_URL}{RESET}")
    start_total_time = time.time()

    admin_session = create_session()
    cust_session = create_session()

    # --------------------------------------------------------------------------
    # 1. Auth & RBAC Security Governance
    # --------------------------------------------------------------------------
    section("1. Authentication & RBAC Governance")

    # 1.1 Admin login
    res = login(admin_session, ADMIN_EMAIL, ADMIN_PASS)
    report("Admin Login", res.status_code == 200 and res.json().get("ok"), f"HTTP {res.status_code}")
    admin_user = res.json().get("data", {}).get("user", {})

    # 1.2 Verify Admin 'me' endpoint
    res_me = admin_session.get(f"{API}/auth.php?action=me")
    report("Admin /me profile inspection", res_me.status_code == 200 and res_me.json()["data"]["user"]["role"] == "admin")

    # 1.3 Register a dedicated customer for testing
    run_id = f"{int(time.time())}_{uuid.uuid4().hex[:6]}"
    cust_email = f"crm_buyer_{run_id}@test.dev"
    cust_pass = "SecurePass123!"
    cust_name = f"Jane Doe {run_id}"

    res_reg = register(cust_session, cust_email, cust_pass, cust_name)
    report("Customer Registration", res_reg.status_code == 201 and res_reg.json().get("ok"), f"User: {cust_email}")
    cust_user = res_reg.json().get("data", {}).get("user", {})
    cust_id = cust_user.get("id")

    # 1.4 RBAC enforcement: Customer cannot access admin ERP endpoints
    res_forbidden_inv = cust_session.get(f"{API}/inventory.php")
    report("RBAC: Customer blocked from inventory management", res_forbidden_inv.status_code == 403, f"HTTP {res_forbidden_inv.status_code}")

    res_forbidden_invc = cust_session.get(f"{API}/invoices.php")
    report("RBAC: Customer blocked from invoices management", res_forbidden_invc.status_code == 403, f"HTTP {res_forbidden_invc.status_code}")

    res_forbidden_po = cust_session.get(f"{API}/purchase-orders.php")
    report("RBAC: Customer blocked from purchase orders", res_forbidden_po.status_code == 403, f"HTTP {res_forbidden_po.status_code}")

    # --------------------------------------------------------------------------
    # 2. CRM (Customer Relationship Management)
    # --------------------------------------------------------------------------
    section("2. CRM: Directory, Profiles, Addresses, Groups, Loyalty, Wishlist")

    # 2.1 Admin Customer Directory listing
    res_cust_list = admin_session.get(f"{API}/customers.php")
    report("CRM: Admin lists customer directory", res_cust_list.status_code == 200 and "customers" in res_cust_list.json().get("data", {}))

    # 2.2 Admin Customer search
    res_cust_search = admin_session.get(f"{API}/customers.php?q={cust_email}")
    search_data = res_cust_search.json().get("data", {}).get("customers", [])
    found_cust = any(c.get("email") == cust_email for c in search_data)
    report("CRM: Search customer by email", found_cust, f"Found {len(search_data)} match(es)")

    # 2.3 Single Customer Dossier inspection
    res_cust_dossier = admin_session.get(f"{API}/customers.php?id={cust_id}")
    dossier = res_cust_dossier.json().get("data", {}).get("customer", {})
    report("CRM: Inspect customer dossier", res_cust_dossier.status_code == 200 and dossier.get("email") == cust_email,
           f"Orders: {dossier.get('order_count')}, Spent: ${dossier.get('total_spent')}")

    # 2.4 Customer Address Book CRUD
    addr_payload = {
        "full_name": cust_name,
        "line1": "742 Evergreen Terrace",
        "city": "Springfield",
        "region": "OR",
        "postal_code": "97477",
        "country": "US",
        "phone": "+15551234567",
        "is_default_shipping": True,
        "is_default_billing": True
    }
    res_addr_create = cust_session.post(f"{API}/addresses.php", json=addr_payload)
    report("CRM: Create customer address", res_addr_create.status_code == 201)
    addr_id = res_addr_create.json().get("data", {}).get("address", {}).get("id")

    res_addr_list = cust_session.get(f"{API}/addresses.php")
    addrs = res_addr_list.json().get("data", {}).get("addresses", [])
    report("CRM: List customer addresses", res_addr_list.status_code == 200 and len(addrs) >= 1)

    # 2.5 Customer Groups Management
    group_code = f"vip_{run_id[:8]}"
    res_grp_create = admin_session.post(f"{API}/customer-groups.php", json={
        "code": group_code,
        "name": f"VIP Atelier {run_id[:6]}",
        "price_markup_pct": "-10.00"  # 10% discount tier
    })
    report("CRM: Create VIP customer group", res_grp_create.status_code in (200, 201))
    group_id = res_grp_create.json().get("data", {}).get("id")

    # Assign customer to VIP group
    res_grp_assign = admin_session.post(f"{API}/customer-groups.php?members=1", json={
        "user_id": cust_id,
        "group_id": group_id
    })
    report("CRM: Assign customer to VIP group", res_grp_assign.status_code in (200, 201))

    # Re-inspect customer dossier to verify group membership
    res_dossier2 = admin_session.get(f"{API}/customers.php?id={cust_id}")
    assigned_groups = res_dossier2.json().get("data", {}).get("customer", {}).get("groups", [])
    report("CRM: Verify VIP group reflection in customer profile", any(g.get("code") == group_code for g in assigned_groups))

    # 2.6 Customer Loyalty Points Engine
    res_points_award = admin_session.post(f"{API}/loyalty.php", json={
        "user_id": cust_id,
        "points": 250,
        "type": "earned"
    })
    report("CRM: Admin awards 250 loyalty points", res_points_award.status_code in (200, 201))

    res_loyalty_me = cust_session.get(f"{API}/loyalty.php?me=1")
    balance = res_loyalty_me.json().get("data", {}).get("balance", 0)
    report("CRM: Customer queries loyalty ledger (?me=1)", balance == 250, f"Balance: {balance} pts")

    # 2.7 Wishlist Management
    # Pick first available product
    prod_list_res = admin_session.get(f"{API}/products.php?per_page=1")
    target_prod = prod_list_res.json()["data"]["products"][0]
    target_pid = target_prod["id"]

    res_wish_add = cust_session.post(f"{API}/wishlist.php", json={"product_id": target_pid})
    report("CRM: Add product to customer wishlist", res_wish_add.status_code == 201)

    res_wish_get = cust_session.get(f"{API}/wishlist.php")
    wish_items = res_wish_get.json().get("data", {}).get("wishlist", [])
    wish_entry = next((w for w in wish_items if w.get("product_id") == target_pid), None)
    report("CRM: List items in customer wishlist", wish_entry is not None)

    if wish_entry:
        res_wish_del = cust_session.delete(f"{API}/wishlist.php?id={wish_entry['id']}")
        report("CRM: Remove product from customer wishlist", res_wish_del.status_code == 200)

    # --------------------------------------------------------------------------
    # 3. ERP & Inventory Control
    # --------------------------------------------------------------------------
    section("3. ERP: Inventory Reporting, Stock Adjustments, Ledger Audit & Purchase Orders")

    # 3.1 Inventory Reports
    res_low = admin_session.get(f"{API}/inventory.php?report=low_stock")
    report("ERP: Low stock report", res_low.status_code == 200 and "products" in res_low.json().get("data", {}))

    res_val = admin_session.get(f"{API}/inventory.php?report=valuation")
    val_data = res_val.json().get("data", {})
    total_val = val_data.get("summary", {}).get("total_value")
    report("ERP: Inventory valuation report", res_val.status_code == 200 and total_val is not None,
           f"Total Valuation: ${total_val}")

    res_mov = admin_session.get(f"{API}/inventory.php?report=movements&per_page=5")
    report("ERP: Stock movement ledger report", res_mov.status_code == 200 and "movements" in res_mov.json().get("data", {}))

    # 3.2 Manual Stock Adjustment & Audit Trail Verification
    # Read product initial stock
    p_res = admin_session.get(f"{API}/products.php?id={target_pid}")
    initial_stock = float(p_res.json()["data"]["product"]["stock"])

    adjust_delta = 15
    res_adj = admin_session.post(f"{API}/inventory.php", json={
        "product_id": target_pid,
        "delta": adjust_delta,
        "reason": "restock",
        "note": f"E2E Restock Audit Test {run_id}"
    })
    report("ERP: Stock manual adjustment (+15 units)", res_adj.status_code == 200 and res_adj.json().get("ok"))
    new_stock = float(res_adj.json()["data"]["stock"])
    report("ERP: Verify mathematical stock increment", new_stock == initial_stock + adjust_delta,
           f"Before: {initial_stock}, After: {new_stock}")

    # Check stock ledger for audit row
    res_ledger = admin_session.get(f"{API}/inventory.php?product_id={target_pid}")
    ledger_entries = res_ledger.json().get("data", {}).get("entries", [])
    latest_entry = ledger_entries[0] if ledger_entries else {}
    report("ERP: Verify stock ledger row exists with reason 'restock'",
           float(latest_entry.get("delta", 0)) == float(adjust_delta) and latest_entry.get("reason") == "restock",
           f"Note: {latest_entry.get('note')}")

    # 3.3 Boundary Check: Reject adjusting stock below zero
    res_neg = admin_session.post(f"{API}/inventory.php", json={
        "product_id": target_pid,
        "delta": -1000000,
        "reason": "manual_adjustment",
        "note": "Negative test"
    })
    report("ERP: Negative stock prevention (rejects below 0 with 422)",
           res_neg.status_code == 422 and res_neg.json().get("error", {}).get("code") == "STOCK_ADJUSTMENT_INVALID")

    # 3.4 Purchase Orders (Supplier Replenishment)
    # Check if variants exist
    res_var = admin_session.get(f"{API}/variants.php?product_id={target_pid}")
    variants = res_var.json().get("data", {}).get("variants", [])
    if variants:
        test_variant_id = variants[0]["id"]
        variant_initial_stock = int(variants[0].get("stock", 0))

        # Create PO
        po_payload = {
            "supplier_name": "Milano Textiles SpA",
            "reference": f"PO-E2E-{run_id[:8]}",
            "notes": "Automated replenishment",
            "items": [
                {
                    "variant_id": test_variant_id,
                    "quantity_ordered": 20,
                    "unit_cost": "12.50"
                }
            ]
        }
        res_po_create = admin_session.post(f"{API}/purchase-orders.php", json=po_payload)
        report("ERP: Create supplier Purchase Order", res_po_create.status_code in (200, 201))
        po_id = res_po_create.json().get("data", {}).get("id")

        # Inspect PO
        res_po_get = admin_session.get(f"{API}/purchase-orders.php?id={po_id}")
        po_status = res_po_get.json().get("data", {}).get("purchase_order", {}).get("status")
        report("ERP: Inspect PO status (draft)", po_status == "draft")

        # Receive PO items (Restocks inventory automatically)
        res_po_receive = admin_session.post(f"{API}/purchase-orders.php?id={po_id}&receive=1")
        report("ERP: Receive Purchase Order items", res_po_receive.status_code == 200)

        # Check variant stock updated
        res_var2 = admin_session.get(f"{API}/variants.php?product_id={target_pid}")
        new_v_stock = int(res_var2.json()["data"]["variants"][0]["stock"])
        report("ERP: Variant stock incremented after PO receipt", new_v_stock == variant_initial_stock + 20,
               f"Before: {variant_initial_stock}, After: {new_v_stock}")
    else:
        report("ERP: Purchase Orders (Skipped: no variants attached to target product)", True)

    # --------------------------------------------------------------------------
    # 4. Billing, Fiscal Engine, Invoicing & Order Lifecycle
    # --------------------------------------------------------------------------
    section("4. Billing, Fiscal Engine, Invoicing & Order Fulfillment Lifecycle")

    # 4.1 Multi-Currency Engine
    res_curr = admin_session.get(f"{API}/currencies.php")
    currencies = res_curr.json().get("data", {}).get("currencies", [])
    report("Billing: List supported currencies", res_curr.status_code == 200 and len(currencies) >= 1,
           f"Available: {[c['code'] for c in currencies]}")

    # 4.2 Tax Engine Calculation
    res_tax_calc = admin_session.get(f"{API}/tax.php?calculate=1&country=US&region=OR")
    report("Billing: Calculate regional tax", res_tax_calc.status_code == 200,
           f"Effective Rate: {res_tax_calc.json().get('data', {}).get('rate', '0.00')}")

    # 4.3 Shipping Engine Calculation
    res_ship_calc = admin_session.get(f"{API}/shipping.php?calculate=1&country=US&region=OR&weight_kg=1.5&subtotal=50.00")
    ship_methods = res_ship_calc.json().get("data", {}).get("methods", [])
    report("Billing: Calculate tiered shipping methods", res_ship_calc.status_code == 200 and len(ship_methods) >= 1,
           f"Found {len(ship_methods)} method(s)")

    # 4.4 End-to-End Order Creation & Processing
    # Customer adds product to cart
    res_cart_add = cust_session.post(f"{API}/cart.php", json={"product_id": target_pid, "quantity": 1})
    report("Cart: Customer adds item to cart", res_cart_add.status_code == 201)

    # Get quote
    quote_payload = {
        "country": "US",
        "region": "OR"
    }
    res_quote = cust_session.post(f"{API}/quote.php", json=quote_payload)
    quote_data = res_quote.json().get("data", {}).get("quote", {})
    report("Billing: Real-time quote retrieval", res_quote.status_code == 200 and "total" in quote_data,
           f"Subtotal: ${quote_data.get('subtotal')}, Total: ${quote_data.get('total')}")

    # Execute atomic checkout
    checkout_payload = {
        "shipping_address": {
            "full_name": cust_name,
            "line1": "742 Evergreen Terrace",
            "city": "Springfield",
            "region": "OR",
            "postal_code": "97477",
            "country": "US"
        }
    }
    res_checkout = cust_session.post(f"{API}/checkout.php", json=checkout_payload)
    report("Checkout: Atomic order execution", res_checkout.status_code == 201 and res_checkout.json().get("ok"))
    order_data = res_checkout.json().get("data", {}).get("order", {})
    order_id = order_data.get("id")

    # 4.5 Invoicing Lifecycle
    res_inv_gen = admin_session.post(f"{API}/invoices.php?order_id={order_id}")
    report("Billing: Generate printable HTML invoice", res_inv_gen.status_code in (200, 201))
    invoice_data = res_inv_gen.json().get("data", {})
    invoice_id = invoice_data.get("id")
    inv_num = invoice_data.get("invoice_number")

    # Download / serve invoice
    res_inv_dl = admin_session.get(f"{API}/invoices.php?id={invoice_id}&download=1")
    report("Billing: Serve / download invoice document", res_inv_dl.status_code == 200 and "text/html" in res_inv_dl.headers.get("Content-Type", ""),
           f"Invoice Number: {inv_num}")

    # 4.6 Order Fulfillment & State Machine
    # Transition: pending -> paid
    res_stat_paid = admin_session.patch(f"{API}/orders.php", json={"id": order_id, "status": "paid"})
    report("Orders: Status transition pending -> paid", res_stat_paid.status_code == 200)

    # Transition: paid -> shipped
    res_shipped = admin_session.patch(f"{API}/orders.php", json={
        "id": order_id,
        "status": "shipped",
        "note": f"Shipped via DHL (DHL-{run_id[:8]})"
    })
    report("Orders: Status transition paid -> shipped", res_shipped.status_code == 200)

    # Transition: shipped -> delivered
    res_delivered = admin_session.patch(f"{API}/orders.php", json={"id": order_id, "status": "delivered"})
    report("Orders: Status transition shipped -> delivered", res_delivered.status_code == 200)

    # 4.7 Customer Returns (RMA) Lifecycle
    res_rma_req = cust_session.post(f"{API}/returns.php", json={
        "order_id": order_id,
        "reason": "Wrong color shade delivered"
    })
    report("RMA: Customer requests return on delivered order", res_rma_req.status_code == 201)
    rma_id = res_rma_req.json().get("data", {}).get("id")

    # Admin approves RMA
    res_rma_approve = admin_session.patch(f"{API}/returns.php?id={rma_id}", json={
        "status": "approved"
    })
    report("RMA: Admin approves return request", res_rma_approve.status_code == 200)

    # Admin marks RMA refunded
    res_rma_refund = admin_session.patch(f"{API}/returns.php?id={rma_id}", json={
        "status": "refunded",
        "refund_amount": order_data.get("total", "10.00")
    })
    report("RMA: Admin processes refund & restock", res_rma_refund.status_code == 200)

    # --------------------------------------------------------------------------
    # 5. Stress Testing & Concurrency Safety
    # --------------------------------------------------------------------------
    section("5. Stress Testing: Concurrency, Inventory Safety & Throughput Benchmark")

    # 5.1 Concurrency Race Condition on Inventory (The Flash-Sale Scenario)
    # Set up a dedicated test product stock to exactly 5 units.
    stress_product_id = target_pid
    # Reset product stock to 5.00
    admin_session.patch(f"{API}/products.php", json={"id": stress_product_id, "stock": 5})
    verify_stock = float(admin_session.get(f"{API}/products.php?id={stress_product_id}").json()["data"]["product"]["stock"])
    print(f"  Initialized Product #{stress_product_id} stock to {verify_stock} units.")

    # Prepare 25 distinct customer sessions
    num_contestants = 25
    contestants = []
    for i in range(num_contestants):
        cs = create_session()
        c_email = f"stress_guest_{run_id}_{i}@test.dev"
        cs.get(f"{API}/cart.php")
        for c in cs.cookies:
            c.secure = False
        # Add 1 unit to cart
        cs.post(f"{API}/cart.php", json={"product_id": stress_product_id, "quantity": 1})
        contestants.append((cs, c_email))

    print(f"  {BOLD}Firing {num_contestants} concurrent checkout requests for 5 available units...{RESET}")

    checkout_results = {"success": 0, "out_of_stock_conflict": 0, "other": 0}
    latencies = []

    def attempt_checkout(item):
        session, email = item
        payload = {
            "email": email,
            "shipping_address": {
                "full_name": f"Contestant {email}",
                "line1": "1 Market St",
                "city": "Portland",
                "region": "OR",
                "postal_code": "97201",
                "country": "US"
            }
        }
        t0 = time.time()
        resp = session.post(f"{API}/checkout.php", json=payload)
        lat = (time.time() - t0) * 1000
        return resp.status_code, resp.json() if resp.headers.get("content-type", "").startswith("application/json") else {}, lat

    with ThreadPoolExecutor(max_workers=25) as executor:
        futures = [executor.submit(attempt_checkout, item) for item in contestants]
        for f in as_completed(futures):
            code, data, lat = f.result()
            latencies.append(lat)
            if code == 201:
                checkout_results["success"] += 1
            elif code == 422:
                err_code = data.get("error", {}).get("code", "")
                if err_code in ("STOCK_CONFLICT", "OUT_OF_STOCK"):
                    checkout_results["out_of_stock_conflict"] += 1
                else:
                    checkout_results["other"] += 1
            else:
                checkout_results["other"] += 1

    # Check ending stock
    final_stock_res = admin_session.get(f"{API}/products.php?id={stress_product_id}")
    final_stock = float(final_stock_res.json()["data"]["product"]["stock"])

    report(
        "Stress Test: Exactly 5 successful checkouts",
        checkout_results["success"] == 5,
        f"Successes: {checkout_results['success']}, Expected: 5"
    )
    report(
        f"Stress Test: Exactly {num_contestants - 5} rejected due to stock depletion",
        checkout_results["out_of_stock_conflict"] == (num_contestants - 5),
        f"Rejected: {checkout_results['out_of_stock_conflict']}"
    )
    report(
        "Stress Test: Zero overselling (Ending stock == 0.00)",
        final_stock == 0.0,
        f"Ending Stock: {final_stock}"
    )

    # 5.2 Concurrent Stock Adjustments (ACID Row-Locking)
    # Set stock to 100
    admin_session.patch(f"{API}/products.php", json={"id": stress_product_id, "stock": 100})
    num_adjustments = 40
    print(f"  {BOLD}Firing {num_adjustments} concurrent stock adjustments (+5 and -5)...{RESET}")

    admin_token = admin_session.cookies.get("access_token")
    def adjust_stock(delta):
        s = create_session()
        s.headers["Authorization"] = f"Bearer {admin_token}"
        reason = "restock" if delta > 0 else "manual_adjustment"
        resp = s.post(f"{API}/inventory.php", json={
            "product_id": stress_product_id,
            "delta": delta,
            "reason": reason,
            "note": f"Concurrent test {delta}"
        })
        return resp.status_code

    with ThreadPoolExecutor(max_workers=10) as executor:
        # Alternating +5 and -5 so net change is 0
        deltas = [5 if i % 2 == 0 else -5 for i in range(num_adjustments)]
        adj_futures = [executor.submit(adjust_stock, d) for d in deltas]
        adj_statuses = [f.result() for f in as_completed(adj_futures)]

    adj_stock_res = admin_session.get(f"{API}/products.php?id={stress_product_id}")
    adj_final_stock = float(adj_stock_res.json()["data"]["product"]["stock"])
    all_adj_200 = all(s == 200 for s in adj_statuses)

    report("Stress Test: All 40 concurrent stock adjustments succeeded (HTTP 200)", all_adj_200)
    report("Stress Test: Net stock balance exact (100.00, zero lost updates)", adj_final_stock == 100.0,
           f"Final Stock: {adj_final_stock}")

    # 5.3 Throughput & Latency Benchmark
    bench_requests = 100
    bench_concurrency = 10
    print(f"  {BOLD}Benchmarking {bench_requests} requests across catalog & inventory (Concurrency: {bench_concurrency})...{RESET}")

    bench_latencies = []
    bench_endpoints = [
        f"{API}/products.php?per_page=12",
        f"{API}/products.php?slug=elastic-thread-spool",
        f"{API}/inventory.php?report=valuation",
        f"{API}/tax.php?calculate=1&country=US&region=OR",
        f"{API}/currencies.php"
    ]

    def hit_endpoint(idx):
        ep = bench_endpoints[idx % len(bench_endpoints)]
        t0 = time.time()
        r = admin_session.get(ep)
        lat = (time.time() - t0) * 1000
        return r.status_code, lat

    t_bench_start = time.time()
    with ThreadPoolExecutor(max_workers=bench_concurrency) as executor:
        b_futures = [executor.submit(hit_endpoint, i) for i in range(bench_requests)]
        for f in as_completed(b_futures):
            code, lat = f.result()
            if code == 200:
                bench_latencies.append(lat)
    t_bench_total = time.time() - t_bench_start

    rps = len(bench_latencies) / t_bench_total
    avg_lat = statistics.mean(bench_latencies) if bench_latencies else 0
    p50_lat = statistics.median(bench_latencies) if bench_latencies else 0
    sorted_lats = sorted(bench_latencies)
    p95_lat = sorted_lats[int(len(sorted_lats) * 0.95)] if sorted_lats else 0
    p99_lat = sorted_lats[int(len(sorted_lats) * 0.99)] if sorted_lats else 0

    print(f"\n{BOLD}Benchmark Performance Results:{RESET}")
    print(f"  Total Requests:  {len(bench_latencies)} / {bench_requests}")
    print(f"  Total Duration:  {t_bench_total:.2f} s")
    print(f"  Throughput:      {BOLD}{GREEN}{rps:.1f} req/s{RESET}")
    print(f"  Average Latency: {avg_lat:.2f} ms")
    print(f"  p50 Latency:     {p50_lat:.2f} ms")
    print(f"  p95 Latency:     {p95_lat:.2f} ms")
    print(f"  p99 Latency:     {p99_lat:.2f} ms")

    report("Stress Benchmark: 100% successful requests", len(bench_latencies) == bench_requests)

    # --------------------------------------------------------------------------
    # Final Summary
    # --------------------------------------------------------------------------
    total_duration = time.time() - start_total_time
    print(f"\n{BOLD}======================================================{RESET}")
    print(f"{BOLD}TEST SUITE SUMMARY:{RESET}")
    print(f"  Passed: {GREEN}{PASS_COUNT}{RESET}")
    print(f"  Failed: {RED}{FAIL_COUNT}{RESET}")
    print(f"  Duration: {total_duration:.2f} seconds")
    print(f"{BOLD}======================================================{RESET}")

    if FAIL_COUNT > 0:
        print(f"\n{RED}Failed Assertions:{RESET}")
        for f in FAILURES:
            print(f"  - {f}")
        sys.exit(1)
    else:
        print(f"\n{GREEN}{BOLD}ALL E2E & STRESS TESTS PASSED SUCCESSFULLY!{RESET}\n")
        sys.exit(0)

if __name__ == "__main__":
    main()
