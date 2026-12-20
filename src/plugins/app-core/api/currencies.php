<?php

declare(strict_types=1);

use AppCore\Auth;
use AppCore\Db;
use AppCore\Http;
use AppCore\Validate;
use AppCore\ValidationException;

require_once __DIR__ . '/_bootstrap.php';

/**
 * /api/currencies.php
 * GET                     — settings:read: list currencies
 * POST                    — settings:manage: create/update a currency
 * PATCH (?id=N or /N)     — settings:manage: update currency (rate, active, default)
 * DELETE (?id=N or /N)    — settings:manage: deactivate a currency
 *
 * rate_vs_default: 1 base/default currency unit = this many of code.
 * E.g. default = PKR:
 * USD rate_vs_default = 0.0036 means 1 PKR = 0.0036 USD (i.e. ~278 PKR per USD).
 */
try {
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    $user = Auth::currentUser();
    $pdo = Db::pdo();
    $table = Db::table('currencies');

    if ($method === 'GET') {
        Auth::requirePermission('settings:read');
        $rows = $pdo->query(
            'SELECT id, code, symbol, rate_vs_default, is_default, is_active, updated_at
             FROM ' . $table . ' ORDER BY is_default DESC, code ASC'
        )->fetchAll();
        Http::ok(['currencies' => array_map(static function (array $r): array {
            return [
                'id' => (int) $r['id'],
                'code' => (string) $r['code'],
                'symbol' => (string) $r['symbol'],
                'rate_vs_default' => (string) $r['rate_vs_default'],
                'is_default' => (bool) $r['is_default'],
                'is_active' => (bool) $r['is_active'],
                'updated_at' => (string) $r['updated_at'],
            ];
        }, $rows)]);
    }

    if (!isset($user) || $user === null) {
        Auth::requireUser(); // 401
    }
    Auth::requirePermission('settings:manage');

    $body = Validate::jsonBody();

    // Extract ID from query param, path info, request uri, or json body
    $id = isset($_GET['id']) ? Validate::int($_GET['id'], 'id', 1, PHP_INT_MAX, false) : null;
    if ($id === null && !empty($_SERVER['PATH_INFO'])) {
        $parts = explode('/', trim($_SERVER['PATH_INFO'], '/'));
        if (!empty($parts[0]) && is_numeric($parts[0])) {
            $id = (int) $parts[0];
        }
    }
    if ($id === null && preg_match('#/currencies(?:\\.php)?/(\\d+)#', $_SERVER['REQUEST_URI'] ?? '', $m)) {
        $id = (int) $m[1];
    }
    if ($id === null && isset($body['id']) && is_numeric($body['id'])) {
        $id = (int) $body['id'];
    }

    // ---- Create or Upsert Currency -----------------------------------------
    if ($method === 'POST') {
        $code = strtoupper(trim(Validate::str($body['code'] ?? null, 'code', 3, 3)));
        $symbol = Validate::str($body['symbol'] ?? null, 'symbol', 1, 10, false) ?? ($code === 'PKR' ? '₨' : '$');
        $rate = Validate::decimal($body['rate_vs_default'] ?? '1.00', 'rate_vs_default', 0.000001, 1000000);
        $isDefault = Validate::bool($body['is_default'] ?? false, 'is_default', false) ?? false;
        $isActive = Validate::bool($body['is_active'] ?? true, 'is_active', false) ?? true;
        \assert($code !== null && $symbol !== null && $rate !== null && $isDefault !== null && $isActive !== null);

        if ($isDefault) {
            $pdo->prepare('UPDATE ' . $table . ' SET is_default = FALSE')->execute();
        }

        $pdo->prepare(
            'INSERT INTO ' . $table . ' (code, symbol, rate_vs_default, is_default, is_active, updated_at)
             VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP(3))
             ON DUPLICATE KEY UPDATE symbol = VALUES(symbol), rate_vs_default = VALUES(rate_vs_default),
                                     is_default = VALUES(is_default), is_active = VALUES(is_active),
                                     updated_at = UTC_TIMESTAMP(3)'
        )->execute([$code, $symbol, $rate, $isDefault ? 1 : 0, $isActive ? 1 : 0]);

        $row = $pdo->prepare('SELECT id FROM ' . $table . ' WHERE code = ? LIMIT 1');
        $row->execute([$code]);
        Http::created(['id' => (int) $row->fetchColumn(), 'code' => $code]);
    }

    // ---- Update Currency ---------------------------------------------------
    if ($method === 'PATCH') {
        if ($id === null) {
            Http::error(400, 'VALIDATION_FAILED', 'Currency ID is required.', ['id' => 'required']);
        }
        $rate = isset($body['rate_vs_default']) ? Validate::decimal($body['rate_vs_default'], 'rate_vs_default', 0.000001, 1000000, false) : null;
        $symbol = isset($body['symbol']) ? Validate::str($body['symbol'], 'symbol', 1, 10, false) : null;
        $isDefault = isset($body['is_default']) ? Validate::bool($body['is_default'], 'is_default', false) : null;
        $isActive = isset($body['is_active']) ? Validate::bool($body['is_active'], 'is_active', false) : null;

        if ($isDefault !== null && $isDefault) {
            $pdo->prepare('UPDATE ' . $table . ' SET is_default = FALSE WHERE id != ?')->execute([$id]);
        }

        $sets = [];
        $params = [];
        if ($rate !== null) { $sets[] = 'rate_vs_default = ?'; $params[] = $rate; }
        if ($symbol !== null) { $sets[] = 'symbol = ?'; $params[] = $symbol; }
        if ($isDefault !== null) { $sets[] = 'is_default = ?'; $params[] = $isDefault ? 1 : 0; }
        if ($isActive !== null) { $sets[] = 'is_active = ?'; $params[] = $isActive ? 1 : 0; }
        $sets[] = 'updated_at = UTC_TIMESTAMP(3)';
        $params[] = $id;

        if (count($sets) > 1) {
            $pdo->prepare('UPDATE ' . $table . ' SET ' . implode(', ', $sets) . ' WHERE id = ?')->execute($params);
        }
        Http::ok(['id' => $id]);
    }

    // ---- Deactivate Currency -----------------------------------------------
    if ($method === 'DELETE') {
        if ($id === null) {
            Http::error(400, 'VALIDATION_FAILED', 'Currency ID is required.', ['id' => 'required']);
        }
        $current = $pdo->prepare('SELECT is_default FROM ' . $table . ' WHERE id = ? LIMIT 1');
        $current->execute([$id]);
        if ((bool) $current->fetchColumn()) {
            Http::error(422, 'INVALID_OPERATION', 'Cannot deactivate the default currency.');
        }
        $pdo->prepare('UPDATE ' . $table . ' SET is_active = FALSE, updated_at = UTC_TIMESTAMP(3) WHERE id = ?')->execute([$id]);
        Http::ok(['id' => $id]);
    }

    Http::error(405, 'METHOD_NOT_ALLOWED', 'Unsupported method for currencies.');
} catch (Throwable $e) {
    Http::fail($e);
}
