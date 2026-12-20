<?php

declare(strict_types=1);

use AppCore\Auth;
use AppCore\Db;
use AppCore\Http;
use AppCore\Validate;
use AppCore\ValidationException;

require_once __DIR__ . '/_bootstrap.php';

/**
 * /api/products.php
 * GET                     — paginated listing (?page, per_page, category, q, sort, min_price, max_price, in_stock, all/include_inactive)
 * GET ?id= or ?slug=      — single product details
 * POST                    — create product (admin only)
 * PATCH                   — update product fields (admin only)
 * DELETE ?id=             — delete or archive product (admin only)
 */
try {
    $pdo = Db::pdo();
    $products = Db::table('products');
    $categories = Db::table('categories');
    $reviews = Db::table('reviews');
    $priceHistory = Db::table('price_history');
    $stockLedger = Db::table('stock_ledger');
    $orderItems = Db::table('order_items');

    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

    // ---- GET: Single Product ------------------------------------------------
    $id = isset($_GET['id']) ? Validate::int($_GET['id'], 'id', 1, PHP_INT_MAX) : null;
    $slug = isset($_GET['slug']) ? Validate::str($_GET['slug'], 'slug', 1, 190) : null;

    if ($method === 'GET' && ($id !== null || $slug !== null)) {
        $stmt = $pdo->prepare(
            'SELECT p.id, p.slug, p.sku, p.name, p.description, p.price, p.currency, p.stock, p.unit,
                    p.category_id, p.image_url, p.metadata, p.is_active, p.created_at, p.updated_at,
                    p.cost, p.low_stock_threshold,
                    c.slug AS category_slug, c.name AS category_name
             FROM ' . $products . ' p
             LEFT JOIN ' . $categories . ' c ON c.id = p.category_id
             WHERE ' . ($id !== null ? 'p.id = ?' : 'p.slug = ?') . '
             LIMIT 1'
        );
        $stmt->execute([$id ?? $slug]);
        $product = $stmt->fetch();
        if ($product === false) {
            Http::error(404, 'NOT_FOUND', 'Product not found.');
        }

        $summary = $pdo->prepare('SELECT COUNT(*) AS review_count, COALESCE(AVG(rating), 0) AS rating_avg FROM ' . $reviews . ' WHERE product_id = ? AND is_approved = TRUE');
        $summary->execute([(int) $product['id']]);
        $summaryRow = $summary->fetch() ?: ['review_count' => 0, 'rating_avg' => 0];

        $specs = $product['metadata'] !== null ? json_decode((string) $product['metadata'], true) : null;

        $variantsTable = Db::table('product_variants');
        $vStmt = $pdo->prepare(
            "SELECT id, sku, attributes, price_adjustment, stock, is_active
             FROM {$variantsTable}
             WHERE product_id = ? AND is_active = 1
             ORDER BY id ASC"
        );
        $vStmt->execute([(int) $product['id']]);
        $variants = array_map(static function (array $v): array {
            $attrs = json_decode((string) ($v['attributes'] ?? '{}'), true);
            return [
                'id' => (int) $v['id'],
                'sku' => (string) $v['sku'],
                'attributes' => is_array($attrs) ? $attrs : [],
                'price_adjustment' => (string) $v['price_adjustment'],
                'stock' => (int) $v['stock'],
            ];
        }, $vStmt->fetchAll());

        Http::ok([
            'product' => [
                'id' => (int) $product['id'],
                'slug' => (string) $product['slug'],
                'sku' => (string) $product['sku'],
                'name' => (string) $product['name'],
                'description' => (string) ($product['description'] ?? ''),
                'price' => (string) $product['price'],
                'cost' => $product['cost'] !== null ? (string) $product['cost'] : null,
                'currency' => (string) ($product['currency'] ?? 'PKR'),
                'stock' => (float) $product['stock'],
                'unit' => (string) ($product['unit'] ?? 'piece'),
                'low_stock_threshold' => (int) ($product['low_stock_threshold'] ?? 5),
                'category_id' => $product['category_id'] !== null ? (int) $product['category_id'] : null,
                'category' => $product['category_slug'] !== null ? ['id' => (int) $product['category_id'], 'slug' => (string) $product['category_slug'], 'name' => (string) $product['category_name']] : null,
                'image_url' => $product['image_url'] !== null ? (string) $product['image_url'] : null,
                'specs' => $specs,
                'variants' => $variants,
                'is_active' => (bool) $product['is_active'],
                'created_at' => (string) $product['created_at'],
                'updated_at' => (string) ($product['updated_at'] ?? $product['created_at']),
            ],
            'reviews_summary' => [
                'count' => (int) $summaryRow['review_count'],
                'average' => round((float) $summaryRow['rating_avg'], 2),
            ],
        ]);
    }

    // ---- POST: Admin Create Product ----------------------------------------
    if ($method === 'POST') {
        Auth::requireAdmin();
        $body = Validate::jsonBody();

        $name = Validate::str($body['name'] ?? null, 'name', 1, 190);
        $price = Validate::decimal($body['price'] ?? null, 'price', 0, 99999999);
        $stock = isset($body['stock']) ? Validate::int($body['stock'], 'stock', 0, 999999) : 0;
        $unit = isset($body['unit']) ? Validate::enum(strtolower(trim($body['unit'])), 'unit', ['piece', 'meter', 'kilo', 'gram', 'yard', 'centimeter', 'pack', 'spool', 'roll', 'liter']) : 'piece';
        $description = isset($body['description']) ? Validate::str($body['description'], 'description', 0, 10000, false) : null;
        $categoryId = !empty($body['category_id']) ? Validate::int($body['category_id'], 'category_id', 1, PHP_INT_MAX, false) : null;
        $imageUrl = isset($body['image_url']) ? Validate::str($body['image_url'], 'image_url', 0, 500, false) : null;
        $cost = isset($body['cost']) && $body['cost'] !== '' ? Validate::decimal($body['cost'], 'cost', 0, 99999999) : null;
        $threshold = isset($body['low_stock_threshold']) ? Validate::int($body['low_stock_threshold'], 'low_stock_threshold', 0, 999999) : 5;
        $isActive = isset($body['is_active']) ? (Validate::bool($body['is_active'], 'is_active') ? 1 : 0) : 1;
        $currency = isset($body['currency']) ? strtoupper(Validate::str($body['currency'], 'currency', 3, 3)) : 'PKR';

        // Generate clean unique slug
        $baseSlug = strtolower(trim((string) preg_replace('/[^A-Za-z0-9-]+/', '-', $name), '-'));
        if ($baseSlug === '') {
            $baseSlug = 'product';
        }
        $slug = $baseSlug;
        $checkSlug = $pdo->prepare('SELECT COUNT(*) FROM ' . $products . ' WHERE slug = ?');
        $checkSlug->execute([$slug]);
        if ((int) $checkSlug->fetchColumn() > 0) {
            $slug = $baseSlug . '-' . substr(bin2hex(random_bytes(3)), 0, 5);
        }

        // Generate unique SKU if not provided
        $sku = !empty($body['sku'])
            ? strtoupper(trim(Validate::str($body['sku'], 'sku', 1, 64)))
            : 'NOTION-' . strtoupper(substr(bin2hex(random_bytes(3)), 0, 6));

        $checkSku = $pdo->prepare('SELECT COUNT(*) FROM ' . $products . ' WHERE sku = ?');
        $checkSku->execute([$sku]);
        if ((int) $checkSku->fetchColumn() > 0) {
            $sku = $sku . '-' . strtoupper(substr(bin2hex(random_bytes(2)), 0, 4));
        }

        $pdo->beginTransaction();
        try {
            $insert = $pdo->prepare(
                'INSERT INTO ' . $products . ' (slug, sku, name, description, price, currency, stock, unit, category_id, image_url, cost, low_stock_threshold, is_active, created_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))'
            );
            $insert->execute([
                $slug,
                $sku,
                $name,
                $description,
                $price,
                $currency,
                $stock,
                $unit,
                $categoryId,
                $imageUrl,
                $cost,
                $threshold,
                $isActive,
            ]);
            $productId = (int) $pdo->lastInsertId();

            // Record initial price history
            $pdo->prepare('INSERT INTO ' . $priceHistory . ' (product_id, price, currency, effective_at) VALUES (?, ?, ?, UTC_TIMESTAMP(3))')
                ->execute([$productId, $price, $currency]);

            // If initial stock > 0, record in stock ledger
            if ($stock > 0) {
                $pdo->prepare(
                    'INSERT INTO ' . $stockLedger . ' (product_id, variant_id, delta, reason, note, created_at)
                     VALUES (?, NULL, ?, \'restock\', \'Initial stock upon product creation\', UTC_TIMESTAMP(3))'
                )->execute([$productId, $stock]);
            }

            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }

        Http::ok([
            'product' => [
                'id' => $productId,
                'slug' => $slug,
                'sku' => $sku,
                'name' => $name,
                'description' => $description,
                'price' => $price,
                'currency' => $currency,
                'stock' => $stock,
                'unit' => $unit,
                'category_id' => $categoryId,
                'image_url' => $imageUrl,
                'cost' => $cost,
                'low_stock_threshold' => $threshold,
                'is_active' => (bool) $isActive,
            ],
        ], [], 201);
    }

    // ---- PATCH: Admin Update Product ---------------------------------------
    if ($method === 'PATCH') {
        Auth::requireAdmin();
        $body = Validate::jsonBody();
        try {
            $id = Validate::int($body['id'] ?? null, 'id', 1, PHP_INT_MAX);
        } catch (ValidationException $e) {
            Http::error(400, 'VALIDATION_FAILED', 'Invalid product id.', $e->fields);
        }
        \assert($id !== null);

        $sets = [];
        $params = [];
        $newPrice = null;
        $newStock = null;

        if (array_key_exists('name', $body)) {
            $sets[] = 'name = ?';
            $params[] = Validate::str($body['name'], 'name', 1, 190);
        }
        if (array_key_exists('sku', $body)) {
            $sets[] = 'sku = ?';
            $params[] = strtoupper(trim(Validate::str($body['sku'], 'sku', 1, 64)));
        }
        if (array_key_exists('description', $body)) {
            $sets[] = 'description = ?';
            $params[] = $body['description'] !== null ? Validate::str($body['description'], 'description', 0, 10000, false) : null;
        }
        if (array_key_exists('price', $body)) {
            $newPrice = Validate::decimal($body['price'], 'price', 0, 99999999);
            $sets[] = 'price = ?';
            $params[] = $newPrice;
        }
        if (array_key_exists('currency', $body)) {
            $sets[] = 'currency = ?';
            $params[] = strtoupper(Validate::str($body['currency'], 'currency', 3, 3));
        }
        if (array_key_exists('unit', $body)) {
            $sets[] = 'unit = ?';
            $params[] = Validate::enum(strtolower(trim($body['unit'])), 'unit', ['piece', 'meter', 'kilo', 'gram', 'yard', 'centimeter', 'pack', 'spool', 'roll', 'liter']);
        }
        if (array_key_exists('cost', $body)) {
            $sets[] = 'cost = ?';
            $params[] = ($body['cost'] !== null && $body['cost'] !== '') ? Validate::decimal($body['cost'], 'cost', 0, 99999999) : null;
        }
        if (array_key_exists('stock', $body)) {
            $newStock = Validate::int($body['stock'], 'stock', 0, 999999);
            $sets[] = 'stock = ?';
            $params[] = $newStock;
        }
        if (array_key_exists('category_id', $body)) {
            $sets[] = 'category_id = ?';
            $params[] = !empty($body['category_id']) ? Validate::int($body['category_id'], 'category_id', 1, PHP_INT_MAX) : null;
        }
        if (array_key_exists('image_url', $body)) {
            $sets[] = 'image_url = ?';
            $params[] = $body['image_url'] !== null ? Validate::str($body['image_url'], 'image_url', 0, 500, false) : null;
        }
        if (array_key_exists('low_stock_threshold', $body)) {
            $sets[] = 'low_stock_threshold = ?';
            $params[] = Validate::int($body['low_stock_threshold'], 'low_stock_threshold', 0, 999999);
        }
        if (array_key_exists('is_active', $body)) {
            $sets[] = 'is_active = ?';
            $params[] = Validate::bool($body['is_active'], 'is_active') ? 1 : 0;
        }

        if ($sets === []) {
            Http::error(400, 'VALIDATION_FAILED', 'Nothing to update.', ['body' => 'provide product fields to update']);
        }

        $pdo->beginTransaction();
        try {
            $lock = $pdo->prepare('SELECT id, stock, currency FROM ' . $products . ' WHERE id = ? LIMIT 1 FOR UPDATE');
            $lock->execute([$id]);
            $current = $lock->fetch();
            if ($current === false) {
                $pdo->rollBack();
                Http::error(404, 'NOT_FOUND', 'Product not found.');
            }

            $stmt = $pdo->prepare('UPDATE ' . $products . ' SET ' . implode(', ', $sets) . ', updated_at = UTC_TIMESTAMP(3) WHERE id = ?');
            $params[] = $id;
            $stmt->execute($params);

            if ($newPrice !== null) {
                $pdo->prepare('INSERT INTO ' . $priceHistory . ' (product_id, price, currency, effective_at) VALUES (?, ?, ?, UTC_TIMESTAMP(3))')
                    ->execute([$id, $newPrice, (string) $current['currency']]);
            }

            if ($newStock !== null) {
                $diff = $newStock - (int) $current['stock'];
                if ($diff !== 0) {
                    $reason = $diff > 0 ? 'restock' : 'manual_adjustment';
                    $pdo->prepare(
                        'INSERT INTO ' . $stockLedger . ' (product_id, variant_id, delta, reason, note, created_at)
                         VALUES (?, NULL, ?, ?, \'Direct stock edit in catalogue console\', UTC_TIMESTAMP(3))'
                    )->execute([$id, $diff, $reason]);
                }
            }

            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }

        Http::ok(['product' => ['id' => $id]]);
    }

    // ---- DELETE: Admin Delete / Archive Product ----------------------------
    if ($method === 'DELETE') {
        Auth::requireAdmin();
        $targetId = isset($_GET['id']) ? Validate::int($_GET['id'], 'id', 1, PHP_INT_MAX) : null;
        if ($targetId === null) {
            $body = Validate::jsonBody();
            $targetId = isset($body['id']) ? Validate::int($body['id'], 'id', 1, PHP_INT_MAX) : null;
        }

        if ($targetId === null) {
            Http::error(400, 'VALIDATION_FAILED', 'Product id is required.', ['id' => 'required']);
        }

        $pdo->beginTransaction();
        try {
            $check = $pdo->prepare('SELECT id, name FROM ' . $products . ' WHERE id = ? LIMIT 1 FOR UPDATE');
            $check->execute([$targetId]);
            $prod = $check->fetch();
            if ($prod === false) {
                $pdo->rollBack();
                Http::error(404, 'NOT_FOUND', 'Product not found.');
            }

            // Check if any order items or purchase orders reference this product
            $orderCheck = $pdo->prepare('SELECT COUNT(*) FROM ' . $orderItems . ' WHERE product_id = ?');
            $orderCheck->execute([$targetId]);
            $poCheck = $pdo->prepare('SELECT COUNT(*) FROM ' . Db::table('purchase_order_items') . ' poi JOIN ' . Db::table('product_variants') . ' pv ON pv.id = poi.variant_id WHERE pv.product_id = ?');
            $poCheck->execute([$targetId]);
            $ordersReferenced = (int) $orderCheck->fetchColumn() + (int) $poCheck->fetchColumn();

            $pdo->prepare('DELETE FROM ' . Db::table('cart_items') . ' WHERE product_id = ?')->execute([$targetId]);

            if ($ordersReferenced > 0) {
                // Referenced in customer purchase history: archive/deactivate rather than breaking historical ledger
                $pdo->prepare('UPDATE ' . $products . ' SET is_active = 0, updated_at = UTC_TIMESTAMP(3) WHERE id = ?')
                    ->execute([$targetId]);
                $pdo->commit();
                Http::ok([
                    'deleted' => false,
                    'archived' => true,
                    'message' => 'Product is referenced in existing orders, so it was safely archived and unlisted from the store.',
                ]);
            } else {
                // Not referenced: clean up child records and delete product row
                foreach (['wishlists', 'reviews', 'price_history', 'stock_ledger', 'stock_reservations', 'product_attributes', 'product_variants'] as $tbl) {
                    $pdo->prepare('DELETE FROM ' . Db::table($tbl) . ' WHERE product_id = ?')->execute([$targetId]);
                }
                $pdo->prepare('DELETE FROM ' . $products . ' WHERE id = ?')->execute([$targetId]);
                $pdo->commit();
                Http::ok([
                    'deleted' => true,
                    'archived' => false,
                    'message' => 'Product was permanently removed.',
                ]);
            }
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }
    }

    // ---- GET: Listing ------------------------------------------------------
    $page = Validate::int($_GET['page'] ?? 1, 'page', 1, 100000) ?? 1;
    $perPage = Validate::int($_GET['per_page'] ?? 24, 'per_page', 1, 100) ?? 24;
    $category = isset($_GET['category']) ? Validate::str($_GET['category'], 'category', 1, 190) : null;
    $q = isset($_GET['q']) ? Validate::str($_GET['q'], 'q', 1, 120) : null;
    $minPrice = isset($_GET['min_price']) ? Validate::decimal($_GET['min_price'], 'min_price', 0, 99999999) : null;
    $maxPrice = isset($_GET['max_price']) ? Validate::decimal($_GET['max_price'], 'max_price', 0, 99999999) : null;
    $inStock = isset($_GET['in_stock']) ? Validate::bool($_GET['in_stock'], 'in_stock') : null;
    $sort = Validate::enum($_GET['sort'] ?? 'created_at', 'sort', ['price', 'name', 'created_at', '-price', '-name', '-created_at']) ?? 'created_at';
    $includeInactive = (isset($_GET['all']) && $_GET['all'] === '1') || (isset($_GET['include_inactive']) && $_GET['include_inactive'] === '1');

    $where = [];
    $params = [];

    if (!$includeInactive) {
        $where[] = 'p.is_active = TRUE';
    }

    if ($category !== null) {
        $where[] = 'c.slug = ?';
        $params[] = $category;
    }
    if ($q !== null) {
        $where[] = '(p.name LIKE ? OR p.sku LIKE ? OR p.description LIKE ?)';
        $params[] = '%' . $q . '%';
        $params[] = '%' . $q . '%';
        $params[] = '%' . $q . '%';
    }
    if ($minPrice !== null) {
        $where[] = 'p.price >= ?';
        $params[] = $minPrice;
    }
    if ($maxPrice !== null) {
        $where[] = 'p.price <= ?';
        $params[] = $maxPrice;
    }
    if ($inStock === true) {
        $where[] = 'p.stock > 0';
    }
    $whereSql = $where !== [] ? implode(' AND ', $where) : '1=1';

    $sortMap = [
        'price' => 'p.price ASC',
        '-price' => 'p.price DESC',
        'name' => 'p.name ASC',
        '-name' => 'p.name DESC',
        'created_at' => 'p.created_at DESC',
        '-created_at' => 'p.created_at ASC',
    ];

    $countStmt = $pdo->prepare('SELECT COUNT(*) FROM ' . $products . ' p LEFT JOIN ' . $categories . ' c ON c.id = p.category_id WHERE ' . $whereSql);
    $countStmt->execute($params);
    $total = (int) $countStmt->fetchColumn();

    $offset = ($page - 1) * $perPage;
    $listStmt = $pdo->prepare(
        'SELECT p.id, p.slug, p.sku, p.name, p.description, p.price, p.currency, p.stock, p.unit,
                p.category_id, p.image_url, p.cost, p.low_stock_threshold, p.is_active, p.created_at, p.updated_at,
                c.slug AS category_slug, c.name AS category_name
         FROM ' . $products . ' p
         LEFT JOIN ' . $categories . ' c ON c.id = p.category_id
         WHERE ' . $whereSql . '
         ORDER BY ' . $sortMap[$sort] . '
         LIMIT ' . $perPage . ' OFFSET ' . $offset
    );
    $listStmt->execute($params);

    $items = array_map(static fn (array $row): array => [
        'id' => (int) $row['id'],
        'slug' => (string) $row['slug'],
        'sku' => (string) $row['sku'],
        'name' => (string) $row['name'],
        'description' => (string) ($row['description'] ?? ''),
        'price' => (string) $row['price'],
        'cost' => $row['cost'] !== null ? (string) $row['cost'] : null,
        'currency' => (string) ($row['currency'] ?? 'PKR'),
        'stock' => (float) $row['stock'],
        'unit' => (string) ($row['unit'] ?? 'piece'),
        'low_stock_threshold' => (int) ($row['low_stock_threshold'] ?? 5),
        'category_id' => $row['category_id'] !== null ? (int) $row['category_id'] : null,
        'category' => $row['category_slug'] !== null ? (string) $row['category_slug'] : null,
        'category_name' => $row['category_name'] !== null ? (string) $row['category_name'] : null,
        'image_url' => $row['image_url'] !== null ? (string) $row['image_url'] : null,
        'is_active' => (bool) $row['is_active'],
        'created_at' => (string) $row['created_at'],
        'updated_at' => (string) ($row['updated_at'] ?? $row['created_at']),
    ], $listStmt->fetchAll());

    Http::ok(['products' => $items], ['page' => $page, 'per_page' => $perPage, 'total' => $total]);
} catch (ValidationException $e) {
    Http::error(400, 'VALIDATION_FAILED', 'Invalid query parameters.', $e->fields);
} catch (Throwable $e) {
    Http::fail($e);
}
