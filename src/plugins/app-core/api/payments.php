<?php

declare(strict_types=1);

use AppCore\Auth;
use AppCore\Db;
use AppCore\Http;
use AppCore\Validate;

require_once __DIR__ . '/_bootstrap.php';

/**
 * /api/payments.php
 * GET  — Returns payment methods (all if admin, enabled-only with public fields if guest/customer)
 * POST / PUT / PATCH — Admin updates payment methods configuration
 */
try {
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    $user = Auth::currentUser();
    $pdo = Db::pdo();
    $storeSettings = Db::table('store_settings');

    $getDefaults = static function (): array {
        return [
            'cod' => [
                'id' => 'cod',
                'name' => 'Cash on Delivery (COD)',
                'enabled' => true,
                'description' => 'Pay cash to the delivery courier rider at your doorstep.',
                'instructions' => 'Please keep the exact cash amount ready at the time of delivery.',
                'fee' => '0.00',
                'min_order' => null,
                'max_order' => null,
            ],
            'bank_transfer' => [
                'id' => 'bank_transfer',
                'name' => 'Direct Bank Transfer (IBFT)',
                'enabled' => true,
                'description' => 'Transfer money directly via online banking or mobile app (Meezan, HBL, Nayapay, Sadapay, etc.).',
                'bank_name' => 'Meezan Bank Limited',
                'account_title' => 'E-Commerce Store Pvt Ltd',
                'account_number' => '01020304050607',
                'iban' => 'PK00MEZN0000000102030405',
                'branch_code' => '0102',
                'instructions' => 'Please transfer the order total to our bank account. Use your Order ID as the transfer reference/remarks. You may also send your payment receipt/screenshot to our WhatsApp.',
                'whatsapp_number' => '03001234567',
            ],
        ];
    };

    $loadConfig = static function () use ($pdo, $storeSettings, $getDefaults): array {
        $stmt = $pdo->prepare("SELECT setting_value FROM {$storeSettings} WHERE setting_key = 'payment_methods'");
        $stmt->execute();
        $val = $stmt->fetchColumn();
        if ($val === false || $val === null || trim((string) $val) === '') {
            return $getDefaults();
        }
        $decoded = json_decode((string) $val, true);
        if (!is_array($decoded)) {
            return $getDefaults();
        }
        $defaults = $getDefaults();
        foreach ($defaults as $k => $def) {
            if (!isset($decoded[$k]) || !is_array($decoded[$k])) {
                $decoded[$k] = $def;
            } else {
                $decoded[$k] = array_merge($def, $decoded[$k]);
            }
        }
        return $decoded;
    };

    if ($method === 'GET') {
        $config = $loadConfig();
        $isAdmin = false;
        if ($user !== null) {
            $role = (string) ($user['role'] ?? '');
            if ($role === 'admin' || Auth::roleFor((int) $user['id']) === 'admin') {
                $isAdmin = true;
            }
        }

        if ($isAdmin) {
            Http::ok(['methods' => $config]);
        }

        // Customer facing list of active payment methods
        $activeList = [];
        foreach ($config as $k => $m) {
            if (!empty($m['enabled'])) {
                $activeList[] = [
                    'id' => $m['id'] ?? $k,
                    'name' => $m['name'] ?? $k,
                    'description' => $m['description'] ?? '',
                    'instructions' => $m['instructions'] ?? '',
                    'fee' => $m['fee'] ?? '0.00',
                    'bank_name' => $m['bank_name'] ?? null,
                    'account_title' => $m['account_title'] ?? null,
                    'account_number' => $m['account_number'] ?? null,
                    'iban' => $m['iban'] ?? null,
                    'branch_code' => $m['branch_code'] ?? null,
                    'whatsapp_number' => $m['whatsapp_number'] ?? null,
                ];
            }
        }

        Http::ok(['methods' => $activeList]);
    }

    if ($method === 'POST' || $method === 'PUT' || $method === 'PATCH') {
        Auth::requirePermission('settings:manage');
        $body = Validate::jsonBody();

        $current = $loadConfig();
        $newMethods = $body['methods'] ?? $body;

        if (is_array($newMethods)) {
            foreach (['cod', 'bank_transfer'] as $key) {
                if (isset($newMethods[$key]) && is_array($newMethods[$key])) {
                    $item = $newMethods[$key];
                    $current[$key]['enabled'] = (bool) ($item['enabled'] ?? false);
                    if (isset($item['name'])) {
                        $current[$key]['name'] = trim((string) $item['name']);
                    }
                    if (isset($item['description'])) {
                        $current[$key]['description'] = trim((string) $item['description']);
                    }
                    if (isset($item['instructions'])) {
                        $current[$key]['instructions'] = trim((string) $item['instructions']);
                    }
                    if (isset($item['fee'])) {
                        $current[$key]['fee'] = trim((string) $item['fee']);
                    }
                    if ($key === 'bank_transfer') {
                        if (isset($item['bank_name'])) $current[$key]['bank_name'] = trim((string) $item['bank_name']);
                        if (isset($item['account_title'])) $current[$key]['account_title'] = trim((string) $item['account_title']);
                        if (isset($item['account_number'])) $current[$key]['account_number'] = trim((string) $item['account_number']);
                        if (isset($item['iban'])) $current[$key]['iban'] = trim((string) $item['iban']);
                        if (isset($item['branch_code'])) $current[$key]['branch_code'] = trim((string) $item['branch_code']);
                        if (isset($item['whatsapp_number'])) $current[$key]['whatsapp_number'] = trim((string) $item['whatsapp_number']);
                    }
                }
            }
        }

        $encoded = json_encode($current, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        $stmt = $pdo->prepare("INSERT INTO {$storeSettings} (setting_key, setting_value, updated_at) 
                               VALUES ('payment_methods', ?, UTC_TIMESTAMP(3))
                               ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = VALUES(updated_at)");
        $stmt->execute([$encoded]);

        Http::ok(['methods' => $current, 'message' => 'Payment methods updated successfully.']);
    }

    Http::error(405, 'METHOD_NOT_ALLOWED', 'Unsupported method for payments.');
} catch (Throwable $e) {
    Http::fail($e);
}
