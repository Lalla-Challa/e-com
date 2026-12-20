<?php

declare(strict_types=1);

use AppCore\Db;

/**
 * 027_payment_methods — Add payment_method, payment_reference, and payment_status to orders,
 * and seed default payment methods (COD and Direct Bank Transfer) in store_settings.
 */
return static function (PDO $pdo): void {
    $orders = Db::table('orders');
    $settings = Db::table('store_settings');

    $hasColumn = static function (string $table, string $column) use ($pdo): bool {
        $stmt = $pdo->prepare(
            'SELECT COUNT(*) FROM information_schema.COLUMNS
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?'
        );
        $stmt->execute([$table, $column]);
        return (int) $stmt->fetchColumn() > 0;
    };

    if (!$hasColumn($orders, 'payment_method')) {
        $pdo->exec("ALTER TABLE {$orders} ADD COLUMN payment_method VARCHAR(32) NOT NULL DEFAULT 'cod' AFTER currency");
    }

    if (!$hasColumn($orders, 'payment_reference')) {
        $pdo->exec("ALTER TABLE {$orders} ADD COLUMN payment_reference VARCHAR(120) NULL AFTER payment_method");
    }

    if (!$hasColumn($orders, 'payment_status')) {
        $pdo->exec("ALTER TABLE {$orders} ADD COLUMN payment_status ENUM('pending','paid','failed','refunded') NOT NULL DEFAULT 'pending' AFTER payment_reference");
    }

    // Ensure store_settings table exists
    $pdo->exec("CREATE TABLE IF NOT EXISTS {$settings} (
        setting_key VARCHAR(120) NOT NULL,
        setting_value TEXT NULL,
        updated_at DATETIME(3) NOT NULL,
        PRIMARY KEY (setting_key)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    // Seed default payment methods if not already set
    $stmt = $pdo->prepare("SELECT COUNT(*) FROM {$settings} WHERE setting_key = 'payment_methods'");
    $stmt->execute();
    if ((int) $stmt->fetchColumn() === 0) {
        $defaultConfig = [
            'cod' => [
                'id' => 'cod',
                'name' => 'Cash on Delivery (COD)',
                'enabled' => true,
                'description' => 'Pay cash to the delivery rider when your parcel arrives.',
                'instructions' => 'Please have the exact cash amount ready for the courier rider.',
                'fee' => '0.00',
                'min_order' => null,
                'max_order' => null,
            ],
            'bank_transfer' => [
                'id' => 'bank_transfer',
                'name' => 'Direct Bank Transfer (IBFT)',
                'enabled' => true,
                'description' => 'Transfer money directly via your banking app (Meezan, HBL, Nayapay, Sadapay, etc.).',
                'bank_name' => 'Meezan Bank Limited',
                'account_title' => 'E-Commerce Store Pvt Ltd',
                'account_number' => '01020304050607',
                'iban' => 'PK00MEZN0000000102030405',
                'branch_code' => '0102',
                'instructions' => 'Please transfer the exact order amount using online banking or mobile app. Enter your Order ID in the payment reference/remarks. You can also share the payment screenshot on WhatsApp.',
                'whatsapp_number' => '03001234567',
            ],
        ];

        $ins = $pdo->prepare("INSERT INTO {$settings} (setting_key, setting_value, updated_at) VALUES ('payment_methods', ?, UTC_TIMESTAMP(3))");
        $ins->execute([json_encode($defaultConfig, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)]);
    }
};
