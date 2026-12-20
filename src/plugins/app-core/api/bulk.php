<?php

declare(strict_types=1);

use AppCore\Auth;
use AppCore\Db;
use AppCore\Http;
use AppCore\Validate;

require_once __DIR__ . '/_bootstrap.php';

/**
 * /api/bulk.php
 * Admin-only bulk operations for Products and Orders.
 */
try {
    $user = Auth::requireAdmin();

    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
        Http::error(405, 'METHOD_NOT_ALLOWED', 'Only POST is supported.');
    }

    $body = Validate::jsonBody();
    $entity = Validate::enum($body['entity'] ?? null, 'entity', ['products', 'orders']);
    $action = Validate::str($body['action'] ?? null, 'action', 1, 40);
    $rawIds = $body['ids'] ?? [];

    if (!is_array($rawIds) || $rawIds === []) {
        Http::error(400, 'VALIDATION_FAILED', 'Select at least one item.');
    }

    $ids = array_values(array_unique(array_filter(array_map('intval', $rawIds), static fn (int $id): bool => $id > 0)));
    if ($ids === []) {
        Http::error(400, 'VALIDATION_FAILED', 'No valid IDs provided.');
    }

    $pdo = Db::pdo();
    $placeholders = implode(',', array_fill(0, count($ids), '?'));

    // =========================================================================
    // PRODUCTS BULK OPERATIONS
    // =========================================================================
    if ($entity === 'products') {
        $products = Db::table('products');
        $orderItems = Db::table('order_items');
        $ledger = Db::table('stock_ledger');

        if ($action === 'activate' || $action === 'archive') {
            $active = $action === 'activate' ? 1 : 0;
            $stmt = $pdo->prepare("UPDATE {$products} SET is_active = ?, updated_at = UTC_TIMESTAMP(3) WHERE id IN ({$placeholders})");
            $stmt->execute(array_merge([$active], $ids));
            $count = $stmt->rowCount();
            Http::ok(['affected' => $count, 'message' => ($active ? 'Listed ' : 'Archived ') . count($ids) . ' product(s).']);
        }

        if ($action === 'set_category') {
            $catId = !empty($body['category_id']) ? Validate::int($body['category_id'], 'category_id', 1, PHP_INT_MAX) : null;
            $stmt = $pdo->prepare("UPDATE {$products} SET category_id = ?, updated_at = UTC_TIMESTAMP(3) WHERE id IN ({$placeholders})");
            $stmt->execute(array_merge([$catId], $ids));
            Http::ok(['affected' => $stmt->rowCount(), 'message' => 'Updated category for ' . count($ids) . ' product(s).']);
        }

        if ($action === 'adjust_price') {
            $mode = Validate::enum($body['mode'] ?? 'percent', 'mode', ['percent', 'fixed', 'set']);
            $val = (float) ($body['value'] ?? 0);

            $pdo->beginTransaction();
            try {
                $sel = $pdo->prepare("SELECT id, price FROM {$products} WHERE id IN ({$placeholders}) FOR UPDATE");
                $sel->execute($ids);
                $upd = $pdo->prepare("UPDATE {$products} SET price = ?, updated_at = UTC_TIMESTAMP(3) WHERE id = ?");
                $affected = 0;
                foreach ($sel->fetchAll() as $row) {
                    $cur = (float) $row['price'];
                    if ($mode === 'set') {
                        $next = max(0.0, $val);
                    } elseif ($mode === 'fixed') {
                        $next = max(0.0, $cur + $val);
                    } else {
                        $next = max(0.0, $cur * (1.0 + $val / 100.0));
                    }
                    $upd->execute([number_format($next, 2, '.', ''), (int) $row['id']]);
                    $affected++;
                }
                $pdo->commit();
                Http::ok(['affected' => $affected, 'message' => "Updated price for {$affected} product(s)."]);
            } catch (Throwable $e) {
                $pdo->rollBack();
                throw $e;
            }
        }

        if ($action === 'adjust_stock') {
            $delta = (int) ($body['delta'] ?? 0);
            if ($delta === 0) {
                Http::error(400, 'VALIDATION_FAILED', 'Stock adjustment delta cannot be zero.');
            }

            $pdo->beginTransaction();
            try {
                $sel = $pdo->prepare("SELECT id, stock FROM {$products} WHERE id IN ({$placeholders}) FOR UPDATE");
                $sel->execute($ids);
                $upd = $pdo->prepare("UPDATE {$products} SET stock = ?, updated_at = UTC_TIMESTAMP(3) WHERE id = ?");
                $insLedger = $pdo->prepare("INSERT INTO {$ledger} (product_id, delta, reason, reference_id, note, created_at) VALUES (?, ?, ?, NULL, ?, UTC_TIMESTAMP(3))");
                $affected = 0;
                foreach ($sel->fetchAll() as $row) {
                    $cur = (int) $row['stock'];
                    $next = max(0, $cur + $delta);
                    $actualDelta = $next - $cur;
                    if ($actualDelta !== 0) {
                        $upd->execute([$next, (int) $row['id']]);
                        $insLedger->execute([
                            (int) $row['id'],
                            $actualDelta,
                            $actualDelta > 0 ? 'restock' : 'correction',
                            'Bulk stock adjustment by ' . $user['full_name'],
                        ]);
                        $affected++;
                    }
                }
                $pdo->commit();
                Http::ok(['affected' => $affected, 'message' => "Adjusted stock for {$affected} product(s)."]);
            } catch (Throwable $e) {
                $pdo->rollBack();
                throw $e;
            }
        }

        if ($action === 'delete') {
            $pdo->beginTransaction();
            try {
                $deleted = 0;
                $archived = 0;
                $checkRef = $pdo->prepare("SELECT COUNT(*) FROM {$orderItems} WHERE product_id = ?");
                $checkPo = $pdo->prepare("SELECT COUNT(*) FROM " . Db::table('purchase_order_items') . " poi JOIN " . Db::table('product_variants') . " pv ON pv.id = poi.variant_id WHERE pv.product_id = ?");
                $delCart = $pdo->prepare("DELETE FROM " . Db::table('cart_items') . " WHERE product_id = ?");
                $arcProd = $pdo->prepare("UPDATE {$products} SET is_active = 0, updated_at = UTC_TIMESTAMP(3) WHERE id = ?");

                $childTables = [
                    'wishlists',
                    'reviews',
                    'price_history',
                    'stock_ledger',
                    'stock_reservations',
                    'product_attributes',
                    'product_variants',
                ];
                $delChildren = array_map(
                    static fn (string $tbl) => $pdo->prepare("DELETE FROM " . Db::table($tbl) . " WHERE product_id = ?"),
                    $childTables
                );
                $delProd = $pdo->prepare("DELETE FROM {$products} WHERE id = ?");

                foreach ($ids as $id) {
                    $checkRef->execute([$id]);
                    $checkPo->execute([$id]);
                    $delCart->execute([$id]);
                    if ((int) $checkRef->fetchColumn() > 0 || (int) $checkPo->fetchColumn() > 0) {
                        $arcProd->execute([$id]);
                        $archived++;
                    } else {
                        foreach ($delChildren as $stmt) {
                            $stmt->execute([$id]);
                        }
                        $delProd->execute([$id]);
                        $deleted += $delProd->rowCount();
                    }
                }
                $pdo->commit();
                $msg = "Deleted {$deleted} product(s)";
                if ($archived > 0) {
                    $msg .= " and archived {$archived} product(s) linked to existing orders";
                }
                Http::ok(['deleted' => $deleted, 'archived' => $archived, 'message' => $msg . '.']);
            } catch (Throwable $e) {
                $pdo->rollBack();
                throw $e;
            }
        }

        Http::error(400, 'UNKNOWN_ACTION', "Unsupported bulk product action: {$action}");
    }

    // =========================================================================
    // ORDERS BULK OPERATIONS
    // =========================================================================
    if ($entity === 'orders') {
        $orders = Db::table('orders');
        $orderNotes = Db::table('order_notes');

        if ($action === 'mark_paid') {
            $pdo->beginTransaction();
            try {
                $sel = $pdo->prepare("SELECT id, status FROM {$orders} WHERE id IN ({$placeholders}) FOR UPDATE");
                $sel->execute($ids);
                $upd = $pdo->prepare("UPDATE {$orders} SET payment_status = 'paid', status = ?, updated_at = UTC_TIMESTAMP(3) WHERE id = ?");
                $insNote = $pdo->prepare("INSERT INTO {$orderNotes} (order_id, author_id, author_name, visibility, body, created_at) VALUES (?, ?, ?, 'internal', ?, UTC_TIMESTAMP(3))");
                $affected = 0;
                foreach ($sel->fetchAll() as $row) {
                    $newStatus = $row['status'] === 'pending' ? 'paid' : $row['status'];
                    $upd->execute([$newStatus, (int) $row['id']]);
                    $insNote->execute([(int) $row['id'], $user['id'], $user['full_name'], 'Bulk payment confirmed as paid.']);
                    $affected++;
                }
                $pdo->commit();
                Http::ok(['affected' => $affected, 'message' => "Marked {$affected} order(s) as Paid."]);
            } catch (Throwable $e) {
                $pdo->rollBack();
                throw $e;
            }
        }

        if ($action === 'set_status') {
            $targetStatus = Validate::enum($body['status'] ?? null, 'status', ['paid', 'shipped', 'delivered', 'cancelled']);
            $transitions = [
                'pending' => ['paid', 'cancelled'],
                'paid' => ['shipped', 'cancelled'],
                'fulfilled' => ['shipped', 'delivered', 'cancelled'],
                'shipped' => ['delivered'],
                'delivered' => [],
                'cancelled' => [],
                'refunded' => [],
            ];

            $pdo->beginTransaction();
            try {
                $sel = $pdo->prepare("SELECT id, status FROM {$orders} WHERE id IN ({$placeholders}) FOR UPDATE");
                $sel->execute($ids);
                $insNote = $pdo->prepare("INSERT INTO {$orderNotes} (order_id, author_id, author_name, visibility, body, created_at) VALUES (?, ?, ?, 'customer', ?, UTC_TIMESTAMP(3))");

                $updated = 0;
                $skipped = 0;
                foreach ($sel->fetchAll() as $row) {
                    $cur = (string) $row['status'];
                    if ($cur === $targetStatus || !in_array($targetStatus, $transitions[$cur] ?? [], true)) {
                        $skipped++;
                        continue;
                    }
                    $sets = ['status = ?', 'updated_at = UTC_TIMESTAMP(3)'];
                    $params = [$targetStatus];
                    if ($targetStatus === 'cancelled') {
                        $sets[] = 'cancelled_at = UTC_TIMESTAMP(3)';
                    } elseif ($targetStatus === 'delivered') {
                        $sets[] = 'delivered_at = UTC_TIMESTAMP(3)';
                    }
                    $params[] = (int) $row['id'];
                    $pdo->prepare("UPDATE {$orders} SET " . implode(', ', $sets) . ' WHERE id = ?')->execute($params);
                    $insNote->execute([(int) $row['id'], $user['id'], $user['full_name'], "Bulk status update from {$cur} to {$targetStatus}."]);
                    $updated++;
                }
                $pdo->commit();
                $msg = "Updated {$updated} order(s) to {$targetStatus}";
                if ($skipped > 0) {
                    $msg .= " ({$skipped} skipped due to state rules)";
                }
                Http::ok(['affected' => $updated, 'skipped' => $skipped, 'message' => $msg . '.']);
            } catch (Throwable $e) {
                $pdo->rollBack();
                throw $e;
            }
        }

        Http::error(400, 'UNKNOWN_ACTION', "Unsupported bulk order action: {$action}");
    }
} catch (Throwable $e) {
    Http::fail($e);
}
