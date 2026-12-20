<?php

declare(strict_types=1);

return static function (\PDO $pdo): void {
    $cartItems = AppCore\Db::table('cart_items');
    $orderItems = AppCore\Db::table('order_items');

    $cols = $pdo->query("SHOW COLUMNS FROM {$cartItems}")->fetchAll(\PDO::FETCH_COLUMN);
    if (!in_array('variant_id', $cols, true)) {
        $pdo->exec("ALTER TABLE {$cartItems} ADD COLUMN variant_id INT UNSIGNED NULL AFTER product_id");
    }
    if (!in_array('custom_options', $cols, true)) {
        $pdo->exec("ALTER TABLE {$cartItems} ADD COLUMN custom_options TEXT NULL AFTER unit_price");
    }

    $oCols = $pdo->query("SHOW COLUMNS FROM {$orderItems}")->fetchAll(\PDO::FETCH_COLUMN);
    if (!in_array('variant_id', $oCols, true)) {
        $pdo->exec("ALTER TABLE {$orderItems} ADD COLUMN variant_id INT UNSIGNED NULL AFTER product_id");
    }
    if (!in_array('custom_options', $oCols, true)) {
        $pdo->exec("ALTER TABLE {$orderItems} ADD COLUMN custom_options TEXT NULL AFTER unit_price");
    }
};
