<?php

declare(strict_types=1);

use AppCore\Auth;
use AppCore\Db;
use AppCore\Env;
use AppCore\Http;
use AppCore\Money;
use AppCore\Validate;
use AppCore\ValidationException;

require_once __DIR__ . '/_bootstrap.php';

/**
 * /api/invoices.php
 * GET                     — list invoices (supports ?page, ?per_page, ?q=, ?status=)
 * GET ?id=N               — single invoice details
 * GET ?id=N&download=1    — serve/download printable invoice HTML
 * POST                    — generate invoice for order (?order_id=N or body {"order_id": N})
 * PATCH ?id=N             — update invoice status (issued, paid, voided)
 */
try {
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    $user = Auth::currentUser();
    $pdo = Db::pdo();
    $invoices = Db::table('invoices');
    $orders = Db::table('orders');
    $orderItems = Db::table('order_items');
    $products = Db::table('products');
    $currencies = Db::table('currencies');
    $users = Db::table('users');
    $uploadDir = Env::projectRoot() . '/wp-content/uploads/invoices';
    if (!is_dir($uploadDir)) {
        @mkdir($uploadDir, 0775, true);
    }

    // ---- Serve printable invoice file --------------------------------------
    if ($method === 'GET' && isset($_GET['download'], $_GET['id'])) {
        Auth::requirePermission('invoices:read');
        $id = Validate::int($_GET['id'], 'id', 1, PHP_INT_MAX);
        \assert($id !== null);
        $row = $pdo->prepare('SELECT pdf_path FROM ' . $invoices . ' WHERE id = ? LIMIT 1');
        $row->execute([$id]);
        $invoice = $row->fetch();
        if ($invoice === false || $invoice['pdf_path'] === null || $invoice['pdf_path'] === '') {
            Http::error(404, 'NOT_FOUND', 'Invoice file not found.');
        }
        $path = $invoice['pdf_path'];
        $real = realpath($path);
        $base = realpath($uploadDir);
        if ($real === false || $base === false || strpos($real, $base . '/') !== 0) {
            Http::error(403, 'FORBIDDEN', 'Invalid invoice path.');
        }
        if (!is_file($real)) {
            Http::error(404, 'NOT_FOUND', 'Invoice file not found.');
        }
        header('Content-Type: text/html; charset=utf-8');
        header('Content-Disposition: inline; filename="' . basename($real) . '"');
        header('Content-Length: ' . filesize($real));
        readfile($real);
        exit;
    }

    // ---- List invoices with search & filters --------------------------------
    if ($method === 'GET' && !isset($_GET['id'])) {
        Auth::requirePermission('invoices:read');
        $page = Validate::int($_GET['page'] ?? 1, 'page', 1, 100000) ?? 1;
        $perPage = Validate::int($_GET['per_page'] ?? 20, 'per_page', 1, 100) ?? 20;
        $q = isset($_GET['q']) ? Validate::str($_GET['q'], 'q', 1, 100) : null;
        $status = isset($_GET['status']) ? Validate::enum($_GET['status'], 'status', ['draft', 'issued', 'paid', 'voided']) : null;

        $where = [];
        $params = [];
        if ($status !== null) {
            $where[] = 'i.status = ?';
            $params[] = $status;
        }
        if ($q !== null) {
            $where[] = '(i.invoice_number LIKE ? OR o.customer_email LIKE ? OR CAST(o.id AS CHAR) LIKE ?)';
            $params[] = '%' . $q . '%';
            $params[] = '%' . $q . '%';
            $params[] = '%' . $q . '%';
        }
        $whereSql = $where !== [] ? 'WHERE ' . implode(' AND ', $where) : '';

        $countStmt = $pdo->prepare('SELECT COUNT(*) FROM ' . $invoices . ' i JOIN ' . $orders . ' o ON o.id = i.order_id ' . $whereSql);
        $countStmt->execute($params);
        $total = (int) $countStmt->fetchColumn();

        $rows = $pdo->prepare(
            'SELECT i.id, i.invoice_number, i.status, i.subtotal, i.tax, i.total,
                    i.currency_code, i.currency_rate, i.issued_at, i.paid_at,
                    i.order_id, o.user_id, o.customer_email, o.status AS order_status, o.created_at AS order_created
             FROM ' . $invoices . ' i
             JOIN ' . $orders . ' o ON o.id = i.order_id
             ' . $whereSql . '
             ORDER BY i.created_at DESC
             LIMIT ' . $perPage . ' OFFSET ' . (($page - 1) * $perPage)
        );
        $rows->execute($params);
        Http::ok([
            'invoices' => array_map(static function (array $r): array {
                return [
                    'id' => (int) $r['id'],
                    'invoice_number' => (string) $r['invoice_number'],
                    'status' => (string) $r['status'],
                    'subtotal' => Money::norm($r['subtotal']),
                    'tax' => Money::norm($r['tax']),
                    'total' => Money::norm($r['total']),
                    'currency_code' => (string) $r['currency_code'],
                    'currency_rate' => (string) $r['currency_rate'],
                    'issued_at' => $r['issued_at'] !== null ? (string) $r['issued_at'] : null,
                    'paid_at' => $r['paid_at'] !== null ? (string) $r['paid_at'] : null,
                    'order_id' => (int) $r['order_id'],
                    'customer_email' => $r['customer_email'] ?? null,
                    'order_status' => (string) $r['order_status'],
                    'order_created' => (string) $r['order_created'],
                ];
            }, $rows->fetchAll()),
        ], ['page' => (int) $page, 'per_page' => (int) $perPage, 'total' => $total]);
    }

    if (!isset($user) || $user === null) {
        Auth::requireUser();
    }
    Auth::requirePermission('invoices:manage');

    // ---- Generate invoice for an order -------------------------------------
    if ($method === 'POST') {
        $orderId = isset($_GET['order_id']) ? Validate::int($_GET['order_id'], 'order_id', 1, PHP_INT_MAX) : null;
        if ($orderId === null) {
            $body = Validate::jsonBody();
            $orderId = isset($body['order_id']) ? Validate::int($body['order_id'], 'order_id', 1, PHP_INT_MAX) : null;
        }
        if ($orderId === null) {
            Http::error(400, 'VALIDATION_FAILED', 'order_id is required.', ['order_id' => 'required']);
        }
        \assert($orderId !== null);

        $pdo->beginTransaction();
        try {
            $orderStmt = $pdo->prepare('SELECT * FROM ' . $orders . ' WHERE id = ? LIMIT 1 FOR UPDATE');
            $orderStmt->execute([$orderId]);
            $orderRow = $orderStmt->fetch();
            if ($orderRow === false) {
                $pdo->rollBack();
                Http::error(404, 'NOT_FOUND', 'Order not found.');
            }

            // Line items with measurement units
            $itemsStmt = $pdo->prepare(
                'SELECT oi.product_id, oi.quantity, oi.unit, oi.unit_price, p.slug, p.name, p.sku, p.unit AS product_unit, p.image_url
                 FROM ' . $orderItems . ' oi
                 JOIN ' . $products . ' p ON p.id = oi.product_id
                 WHERE oi.order_id = ? ORDER BY oi.id ASC'
            );
            $itemsStmt->execute([$orderId]);

            $unitLabels = [
                'meter' => 'Metre (m)',
                'kilo' => 'Kilogram (kg)',
                'gram' => 'Gram (g)',
                'yard' => 'Yard (yd)',
                'centimeter' => 'Centimetre (cm)',
                'piece' => 'Piece',
                'pack' => 'Pack',
                'spool' => 'Spool',
                'roll' => 'Roll',
                'liter' => 'Litre (L)',
            ];

            $orderRow['items'] = array_map(static function (array $r) use ($unitLabels): array {
                $unit = !empty($r['unit']) ? (string) $r['unit'] : (!empty($r['product_unit']) ? (string) $r['product_unit'] : 'piece');
                return [
                    'product_id' => (int) $r['product_id'],
                    'quantity' => (float) $r['quantity'],
                    'unit' => $unit,
                    'unit_label' => $unitLabels[$unit] ?? ucfirst($unit),
                    'sku' => (string) ($r['sku'] ?? '—'),
                    'unit_price' => Money::norm($r['unit_price']),
                    'line_total' => Money::mul(Money::norm($r['unit_price']), (string) $r['quantity']),
                    'name' => (string) $r['name'],
                    'slug' => (string) $r['slug'],
                    'image_url' => $r['image_url'] !== null ? (string) $r['image_url'] : null,
                ];
            }, $itemsStmt->fetchAll());

            // Idempotent: return existing invoice if already issued
            $existing = $pdo->prepare('SELECT id, invoice_number, status, pdf_path FROM ' . $invoices . ' WHERE order_id = ? LIMIT 1');
            $existing->execute([$orderId]);
            $existingInv = $existing->fetch();
            if ($existingInv !== false) {
                $pdo->commit();
                Http::ok([
                    'id' => (int) $existingInv['id'],
                    'invoice_number' => (string) $existingInv['invoice_number'],
                    'status' => (string) $existingInv['status'],
                    'pdf_path' => $existingInv['pdf_path'],
                ]);
            }

            // Resolve currency code & symbol
            $currencyCode = !empty($orderRow['currency']) ? (string) $orderRow['currency'] : 'PKR';
            $curr = $pdo->prepare('SELECT symbol, rate_vs_default FROM ' . $currencies . ' WHERE code = ? LIMIT 1');
            $curr->execute([$currencyCode]);
            $currRow = $curr->fetch();
            $currencySymbol = $currRow !== false ? (string) $currRow['symbol'] : ($currencyCode === 'PKR' ? '₨' : '$');
            $currencyRate = $currRow !== false ? (string) $currRow['rate_vs_default'] : '1.000000';

            $invoiceNumber = (string) (Env::get('INVOICE_PREFIX', 'INV') ?? 'INV') . '-' . str_pad((string) $orderId, 6, '0', STR_PAD_LEFT);
            $subtotal = Money::norm($orderRow['subtotal']);
            $tax = Money::norm($orderRow['tax'] ?? 0);
            $total = Money::norm($orderRow['total']);

            $pdfPath = $uploadDir . '/' . $invoiceNumber . '.html';
            $html = buildInvoiceHtml($invoiceNumber, $orderRow, $currencyCode, $currencySymbol, $currencyRate);
            file_put_contents($pdfPath, $html);

            $issuedAt = gmdate('Y-m-d H:i:s.v');
            $status = in_array((string) $orderRow['status'], ['paid', 'shipped', 'delivered'], true) ? 'paid' : 'issued';
            $paidAt = $status === 'paid' ? $issuedAt : null;

            $pdo->prepare(
                'INSERT INTO ' . $invoices . ' (order_id, invoice_number, status, subtotal, tax, total, currency_code, currency_rate, pdf_path, issued_at, paid_at, created_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))'
            )->execute([
                $orderId,
                $invoiceNumber,
                $status,
                $subtotal,
                $tax,
                $total,
                $currencyCode,
                $currencyRate,
                $pdfPath,
                $issuedAt,
                $paidAt,
            ]);
            $invoiceId = (int) $pdo->lastInsertId();

            $pdo->commit();

            Http::created([
                'id' => $invoiceId,
                'invoice_number' => $invoiceNumber,
                'status' => $status,
                'pdf_path' => $pdfPath,
            ]);
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }
    }

    // ---- Single invoice details --------------------------------------------
    if ($method === 'GET' && isset($_GET['id'])) {
        Auth::requirePermission('invoices:read');
        $id = Validate::int($_GET['id'], 'id', 1, PHP_INT_MAX);
        \assert($id !== null);
        $row = $pdo->prepare(
            'SELECT i.*, o.user_id, o.customer_email, o.status AS order_status, o.created_at AS order_created
             FROM ' . $invoices . ' i
             JOIN ' . $orders . ' o ON o.id = i.order_id
             WHERE i.id = ? LIMIT 1'
        );
        $row->execute([$id]);
        $inv = $row->fetch();
        if ($inv === false) {
            Http::error(404, 'NOT_FOUND', 'Invoice not found.');
        }
        Http::ok([
            'invoice' => [
                'id' => (int) $inv['id'],
                'invoice_number' => (string) $inv['invoice_number'],
                'status' => (string) $inv['status'],
                'subtotal' => Money::norm($inv['subtotal']),
                'tax' => Money::norm($inv['tax']),
                'total' => Money::norm($inv['total']),
                'currency_code' => (string) $inv['currency_code'],
                'currency_rate' => (string) $inv['currency_rate'],
                'issued_at' => $inv['issued_at'] !== null ? (string) $inv['issued_at'] : null,
                'paid_at' => $inv['paid_at'] !== null ? (string) $inv['paid_at'] : null,
                'pdf_path' => $inv['pdf_path'],
                'order_id' => (int) $inv['order_id'],
                'customer_email' => $inv['customer_email'] ?? null,
                'order_status' => (string) $inv['order_status'],
                'order_created' => (string) $inv['order_created'],
            ],
        ]);
    }

    // ---- Mark paid / voided / issued ---------------------------------------
    if ($method === 'PATCH') {
        $id = isset($_GET['id']) ? Validate::int($_GET['id'], 'id', 1, PHP_INT_MAX) : null;
        $body = Validate::jsonBody();
        if ($id === null && isset($body['id'])) {
            $id = Validate::int($body['id'], 'id', 1, PHP_INT_MAX);
        }
        $status = Validate::enum($body['status'] ?? null, 'status', ['issued', 'paid', 'voided']);
        \assert($id !== null && $status !== null);

        $sets = ['status = ?', 'updated_at = UTC_TIMESTAMP(3)'];
        $params = [$status];
        if ($status === 'paid') {
            $sets[] = 'paid_at = UTC_TIMESTAMP(3)';
        } elseif ($status === 'voided') {
            $sets[] = 'paid_at = NULL';
        }
        $params[] = $id;
        $pdo->prepare('UPDATE ' . $invoices . ' SET ' . implode(', ', $sets) . ' WHERE id = ?')->execute($params);
        Http::ok(['id' => $id, 'status' => $status]);
    }

    Http::error(405, 'METHOD_NOT_ALLOWED', 'Unsupported method for invoices.');
} catch (Throwable $e) {
    Http::fail($e);
}

/**
 * Build an official, high-quality, printable HTML invoice document.
 */
function buildInvoiceHtml(string $invoiceNumber, array $order, string $currencyCode, string $currencySymbol, string $currencyRate): string
{
    $storeName = htmlspecialchars((string) (Env::get('STORE_NAME') ?? 'Buttonwalay'), ENT_QUOTES);
    $storeEmail = htmlspecialchars((string) (Env::get('STORE_EMAIL') ?? 'billing@buttonwalay.com'), ENT_QUOTES);
    $storeAddress = htmlspecialchars((string) (Env::get('STORE_ADDRESS') ?? 'Rye Lane Works / Dispatched Worldwide'), ENT_QUOTES);
    $taxId = htmlspecialchars((string) (Env::get('STORE_TAX_ID') ?? 'PK-NTN-9284710-5'), ENT_QUOTES);

    $shippingAddress = $order['shipping_address'] !== null ? json_decode((string) $order['shipping_address'], true) : [];
    $shippingAddress = \is_array($shippingAddress) ? $shippingAddress : [];
    $billingAddress = $order['billing_address'] !== null ? json_decode((string) $order['billing_address'], true) : [];
    $billingAddress = \is_array($billingAddress) ? $billingAddress : $shippingAddress;

    $esc = static function (mixed $v): string {
        return htmlspecialchars((string) $v, ENT_QUOTES);
    };

    $invoiceDate = gmdate('Y-m-d');
    $subtotal = number_format((float) ($order['subtotal'] ?? 0), 2);
    $discount = number_format((float) ($order['discount'] ?? 0), 2);
    $shipping = number_format((float) ($order['shipping'] ?? 0), 2);
    $tax = number_format((float) ($order['tax'] ?? 0), 2);
    $total = number_format((float) ($order['total'] ?? 0), 2);

    $isPaid = in_array((string) ($order['status'] ?? ''), ['paid', 'shipped', 'delivered'], true);
    $statusText = $isPaid ? 'PAID' : 'PAYMENT PENDING';
    $statusClass = $isPaid ? 'stamp-paid' : 'stamp-pending';

    $itemsHtml = '';
    if (isset($order['items']) && \is_array($order['items'])) {
        $idx = 1;
        foreach ($order['items'] as $item) {
            $unitStr = $esc($item['unit_label'] ?? $item['unit'] ?? 'Piece');
            $qty = (float) ($item['quantity'] ?? 1);
            $qtyFormatted = $qty == (int) $qty ? (string) (int) $qty : number_format($qty, 2);
            $unitPriceFormatted = number_format((float) ($item['unit_price'] ?? 0), 2);
            $lineTotalFormatted = number_format((float) ($item['line_total'] ?? 0), 2);

            $itemsHtml .= '<tr>'
                . '<td style="text-align:center; color:#777;">' . $idx++ . '</td>'
                . '<td>'
                . '  <strong>' . $esc($item['name'] ?? 'Item') . '</strong>'
                . '  <div style="font-size:10px; color:#666;">SKU: ' . $esc($item['sku'] ?? '—') . '</div>'
                . '</td>'
                . '<td style="text-align:center;">' . $unitStr . '</td>'
                . '<td style="text-align:center; font-weight:600;">' . $qtyFormatted . '</td>'
                . '<td style="text-align:right;">' . $currencySymbol . ' ' . $unitPriceFormatted . '</td>'
                . '<td style="text-align:right; font-weight:600;">' . $currencySymbol . ' ' . $lineTotalFormatted . '</td>'
                . '</tr>';
        }
    }

    $customerName = $esc($shippingAddress['full_name'] ?? $order['customer_email'] ?? 'Valued Customer');
    $customerPhone = $esc($shippingAddress['phone'] ?? '—');
    $customerEmail = $esc($order['customer_email'] ?? '—');

    $css = <<<CSS
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    font-size: 13px;
    color: #1e1e1e;
    background: #f4f4f2;
    padding: 30px;
  }
  .invoice-container {
    max-width: 820px;
    margin: 0 auto;
    background: #ffffff;
    border: 1px solid #e2e2e0;
    box-shadow: 0 4px 16px rgba(0,0,0,0.06);
    padding: 40px;
    border-radius: 4px;
  }
  .header-grid {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    border-bottom: 2px solid #1a1a1a;
    padding-bottom: 24px;
    margin-bottom: 28px;
  }
  .company-brand h1 {
    font-size: 26px;
    font-weight: 800;
    letter-spacing: 2px;
    color: #1a1a1a;
    text-transform: uppercase;
  }
  .company-brand p {
    font-size: 11px;
    color: #666;
    margin-top: 3px;
  }
  .meta-box {
    text-align: right;
  }
  .meta-box .invoice-title {
    font-size: 22px;
    font-weight: 700;
    color: #1a1a1a;
    letter-spacing: 0.5px;
  }
  .meta-box .meta-row {
    font-size: 12px;
    color: #555;
    margin-top: 4px;
  }
  .status-badge {
    display: inline-block;
    padding: 4px 10px;
    font-size: 11px;
    font-weight: 700;
    border-radius: 3px;
    margin-top: 8px;
    letter-spacing: 0.5px;
    text-transform: uppercase;
  }
  .stamp-paid {
    background: #dcfce7;
    color: #15803d;
    border: 1px solid #86efac;
  }
  .stamp-pending {
    background: #fef3c7;
    color: #b45309;
    border: 1px solid #fde68a;
  }
  .address-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 32px;
    margin-bottom: 28px;
  }
  .address-col h3 {
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 1px;
    color: #888;
    margin-bottom: 8px;
    border-bottom: 1px solid #eee;
    padding-bottom: 4px;
  }
  .address-col p {
    line-height: 1.5;
    color: #333;
  }
  table.items-table {
    width: 100%;
    border-collapse: collapse;
    margin-bottom: 28px;
  }
  table.items-table th {
    background: #fafaf8;
    color: #444;
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    padding: 10px 12px;
    border-top: 1px solid #e5e5e5;
    border-bottom: 2px solid #ddd;
  }
  table.items-table td {
    padding: 12px;
    border-bottom: 1px solid #eee;
    vertical-align: middle;
  }
  .summary-section {
    display: flex;
    justify-content: flex-end;
    margin-bottom: 30px;
  }
  .summary-table {
    width: 320px;
  }
  .summary-table .row {
    display: flex;
    justify-content: space-between;
    padding: 6px 0;
    font-size: 13px;
    color: #444;
  }
  .summary-table .row.grand-total {
    border-top: 2px solid #1a1a1a;
    margin-top: 8px;
    padding-top: 10px;
    font-size: 17px;
    font-weight: 800;
    color: #1a1a1a;
  }
  .invoice-footer {
    border-top: 1px solid #eee;
    padding-top: 20px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 11px;
    color: #777;
  }
  @media print {
    body { background: #fff; padding: 0; }
    .invoice-container { border: none; box-shadow: none; padding: 0; max-width: 100%; }
    .no-print { display: none; }
  }
CSS;

    $printButton = '<div class="no-print" style="text-align:center; margin-bottom:20px;">'
        . '<button onclick="window.print()" style="background:#1a1a1a; color:#fff; border:none; padding:10px 20px; font-size:14px; font-weight:600; border-radius:3px; cursor:pointer;">Print / Save as PDF</button>'
        . '</div>';

    return '<!DOCTYPE html>'
        . '<html lang="en">'
        . '<head>'
        . '<meta charset="utf-8">'
        . '<title>Tax Invoice ' . $esc($invoiceNumber) . '</title>'
        . '<style>' . $css . '</style>'
        . '</head>'
        . '<body>'
        . $printButton
        . '<div class="invoice-container">'
        . '  <div class="header-grid">'
        . '    <div class="company-brand">'
        . '      <h1>' . $storeName . '</h1>'
        . '      <p>' . $storeAddress . '</p>'
        . '      <p>Email: ' . $storeEmail . ' | Tax NTN: ' . $taxId . '</p>'
        . '    </div>'
        . '    <div class="meta-box">'
        . '      <div class="invoice-title">' . $esc($invoiceNumber) . '</div>'
        . '      <div class="meta-row"><strong>Order Ref:</strong> #' . str_pad((string) $order['id'], 6, '0', STR_PAD_LEFT) . '</div>'
        . '      <div class="meta-row"><strong>Date:</strong> ' . $esc($invoiceDate) . '</div>'
        . '      <div class="meta-row"><strong>Currency:</strong> ' . $esc($currencyCode) . ' (' . $currencySymbol . ')</div>'
        . '      <div><span class="status-badge ' . $statusClass . '">' . $statusText . '</span></div>'
        . '    </div>'
        . '  </div>'

        . '  <div class="address-grid">'
        . '    <div class="address-col">'
        . '      <h3>Bill To</h3>'
        . '      <p><strong>' . $customerName . '</strong></p>'
        . '      <p>' . $esc($billingAddress['line1'] ?? $shippingAddress['line1'] ?? '') . '</p>'
        . '      <p>' . $esc($billingAddress['city'] ?? $shippingAddress['city'] ?? '') . ', ' . $esc($billingAddress['postal_code'] ?? $shippingAddress['postal_code'] ?? '') . '</p>'
        . '      <p>' . $esc($billingAddress['country'] ?? $shippingAddress['country'] ?? '') . '</p>'
        . '      <p>Email: ' . $customerEmail . '</p>'
        . '    </div>'
        . '    <div class="address-col">'
        . '      <h3>Ship To</h3>'
        . '      <p><strong>' . $customerName . '</strong></p>'
        . '      <p>' . $esc($shippingAddress['line1'] ?? '') . '</p>'
        . '      <p>' . $esc($shippingAddress['city'] ?? '') . ', ' . $esc($shippingAddress['postal_code'] ?? '') . '</p>'
        . '      <p>' . $esc($shippingAddress['country'] ?? '') . '</p>'
        . '      <p>Phone: ' . $customerPhone . '</p>'
        . '    </div>'
        . '  </div>'

        . '  <table class="items-table">'
        . '    <thead><tr>'
        . '      <th style="width:30px; text-align:center;">#</th>'
        . '      <th>Description</th>'
        . '      <th style="text-align:center; width:90px;">Unit of Measure</th>'
        . '      <th style="text-align:center; width:70px;">Qty</th>'
        . '      <th style="text-align:right; width:120px;">Unit Price</th>'
        . '      <th style="text-align:right; width:120px;">Total Amount</th>'
        . '    </tr></thead>'
        . '    <tbody>' . $itemsHtml . '</tbody>'
        . '  </table>'

        . '  <div class="summary-section">'
        . '    <div class="summary-table">'
        . '      <div class="row"><span>Subtotal:</span><span>' . $currencySymbol . ' ' . $subtotal . '</span></div>'
        . ((float) ($order['discount'] ?? 0) > 0 ? '      <div class="row" style="color:#b91c1c;"><span>Discount:</span><span>− ' . $currencySymbol . ' ' . $discount . '</span></div>' : '')
        . '      <div class="row"><span>Shipping / Carriage:</span><span>' . $currencySymbol . ' ' . $shipping . '</span></div>'
        . '      <div class="row"><span>Sales Tax / GST:</span><span>' . $currencySymbol . ' ' . $tax . '</span></div>'
        . '      <div class="row grand-total"><span>Total Amount:</span><span>' . $currencySymbol . ' ' . $total . '</span></div>'
        . '    </div>'
        . '  </div>'

        . '  <div class="invoice-footer">'
        . '    <span>Thank you for choosing ' . $storeName . '. Genuine artisanal sewing notions and craftsmanship.</span>'
        . '    <span>Computer generated official tax invoice</span>'
        . '  </div>'
        . '</div>'
        . '</body>'
        . '</html>';
}
