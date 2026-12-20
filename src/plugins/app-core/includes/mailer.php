<?php

declare(strict_types=1);

namespace AppCore;

/**
 * Transactional email service:
 * - Messages are queued durably in app_email_outbox.
 * - Outbox is drained via SmtpTransport (CLI, cron, or admin trigger).
 * - Generates clean Plaintext & responsive HTML templates.
 */
final class Mailer
{
    /**
     * Retrieve current SMTP settings from store_settings or environment variables.
     * @return array{
     *   enabled: bool,
     *   host: string,
     *   port: int,
     *   encryption: string,
     *   username: string,
     *   password: string,
     *   from_email: string,
     *   from_name: string
     * }
     */
    public static function getSmtpConfig(): array
    {
        $defaults = [
            'enabled' => !empty(getenv('SMTP_HOST')),
            'host' => getenv('SMTP_HOST') ?: 'smtp.gmail.com',
            'port' => (int) (getenv('SMTP_PORT') ?: 587),
            'encryption' => getenv('SMTP_ENCRYPTION') ?: 'tls',
            'username' => getenv('SMTP_USERNAME') ?: '',
            'password' => getenv('SMTP_PASSWORD') ?: '',
            'from_email' => getenv('SMTP_FROM_EMAIL') ?: 'orders@buttonwalay.test',
            'from_name' => getenv('SMTP_FROM_NAME') ?: 'Buttonwalay Store',
        ];

        try {
            $pdo = Db::pdo();
            $storeSettings = Db::table('store_settings');
            $stmt = $pdo->prepare("SELECT setting_value FROM {$storeSettings} WHERE setting_key = 'smtp_settings'");
            $stmt->execute();
            $val = $stmt->fetchColumn();
            if ($val !== false && $val !== null && trim((string) $val) !== '') {
                $decoded = json_decode((string) $val, true);
                if (is_array($decoded)) {
                    return array_merge($defaults, $decoded);
                }
            }
        } catch (\Throwable $e) {
            Http::logError('Failed to read smtp_settings: ' . $e->getMessage());
        }

        return $defaults;
    }

    /**
     * Save SMTP settings to store_settings.
     * @param array<string, mixed> $config
     */
    public static function saveSmtpConfig(array $config): array
    {
        $current = self::getSmtpConfig();
        $updated = [
            'enabled' => (bool) ($config['enabled'] ?? $current['enabled']),
            'host' => trim((string) ($config['host'] ?? $current['host'])),
            'port' => (int) ($config['port'] ?? $current['port']),
            'encryption' => strtolower(trim((string) ($config['encryption'] ?? $current['encryption']))),
            'username' => trim((string) ($config['username'] ?? $current['username'])),
            'password' => isset($config['password']) && $config['password'] !== '' ? (string) $config['password'] : $current['password'],
            'from_email' => trim((string) ($config['from_email'] ?? $current['from_email'])),
            'from_name' => trim((string) ($config['from_name'] ?? $current['from_name'])),
        ];

        $pdo = Db::pdo();
        $storeSettings = Db::table('store_settings');
        $encoded = json_encode($updated, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        $stmt = $pdo->prepare("INSERT INTO {$storeSettings} (setting_key, setting_value, updated_at) 
                               VALUES ('smtp_settings', ?, UTC_TIMESTAMP(3))
                               ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = VALUES(updated_at)");
        $stmt->execute([$encoded]);

        return $updated;
    }

    /**
     * Send an immediate test email to verify SMTP host, port, credentials, and TLS handshake.
     * @param array<string, mixed> $config
     */
    public static function testConnection(array $config, string $testRecipient): void
    {
        $subject = 'SMTP Connection Test — Buttonwalay Store';
        $text = "Assalam-o-Alaikum,\n\n"
            . "This is a test email sent from your Buttonwalay e-commerce store.\n"
            . "Your SMTP configuration is working correctly!\n\n"
            . "Host: {$config['host']}:{$config['port']} ({$config['encryption']})\n"
            . "From: {$config['from_name']} <{$config['from_email']}>\n"
            . "Time: " . date('Y-m-d H:i:s T') . "\n";

        $html = "<div style=\"font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 8px;\">"
            . "<h2 style=\"color: #1a1a1a; margin-top: 0;\">SMTP Connection Test Successful</h2>"
            . "<p style=\"color: #4a5568; line-height: 1.5;\">Assalam-o-Alaikum,</p>"
            . "<p style=\"color: #4a5568; line-height: 1.5;\">This is a live test email sent from your Buttonwalay store. Your SMTP server credentials and TLS handshake are verified and operational!</p>"
            . "<div style=\"background: #f7fafc; border-left: 4px solid #2e7d32; padding: 12px 16px; margin: 20px 0; font-size: 14px; font-family: monospace;\">"
            . "<strong>Host:</strong> {$config['host']}:{$config['port']} (" . strtoupper((string) $config['encryption']) . ")<br>"
            . "<strong>Sender:</strong> " . htmlspecialchars((string) $config['from_name']) . " &lt;" . htmlspecialchars((string) $config['from_email']) . "&gt;<br>"
            . "<strong>Sent At:</strong> " . date('Y-m-d H:i:s T') . "<br>"
            . "</div>"
            . "<p style=\"color: #718096; font-size: 13px;\">Buttonwalay E-Commerce System</p>"
            . "</div>";

        SmtpTransport::send($config, $testRecipient, $subject, $text, $html, 'Test Recipient');
    }

    /**
     * Drain pending outbox emails and transmit via SMTP.
     * @return array{processed: int, sent: int, failed: int, errors: list<string>}
     */
    public static function drain(int $batchSize = 25): array
    {
        $config = self::getSmtpConfig();
        if (empty($config['enabled']) || empty($config['host']) || empty($config['from_email'])) {
            return [
                'processed' => 0,
                'sent' => 0,
                'failed' => 0,
                'errors' => ['SMTP is currently disabled or unconfigured in Settings.'],
            ];
        }

        $pdo = Db::pdo();
        $outbox = Db::table('email_outbox');

        // Select candidate emails
        $stmt = $pdo->prepare(
            "SELECT * FROM {$outbox} 
             WHERE status = 'queued' OR (status = 'failed' AND attempts < 5)
             ORDER BY id ASC LIMIT ?"
        );
        $stmt->bindValue(1, $batchSize, \PDO::PARAM_INT);
        $stmt->execute();
        $rows = $stmt->fetchAll();

        $processed = 0;
        $sent = 0;
        $failed = 0;
        $errors = [];

        foreach ($rows as $row) {
            $id = (int) $row['id'];
            $processed++;

            // Mark as sending
            $pdo->prepare("UPDATE {$outbox} SET status = 'sending' WHERE id = ?")->execute([$id]);

            try {
                SmtpTransport::send(
                    $config,
                    (string) $row['to_email'],
                    (string) $row['subject'],
                    (string) $row['body_text'],
                    $row['body_html'] !== null ? (string) $row['body_html'] : null,
                    $row['to_name'] !== null ? (string) $row['to_name'] : null
                );

                $pdo->prepare(
                    "UPDATE {$outbox} SET status = 'sent', sent_at = UTC_TIMESTAMP(3), attempts = attempts + 1, last_error = NULL WHERE id = ?"
                )->execute([$id]);
                $sent++;
            } catch (\Throwable $e) {
                $errMsg = mb_substr($e->getMessage(), 0, 500);
                $pdo->prepare(
                    "UPDATE {$outbox} SET status = 'failed', last_error = ?, attempts = attempts + 1 WHERE id = ?"
                )->execute([$errMsg, $id]);
                $failed++;
                $errors[] = "Email #{$id} to {$row['to_email']}: {$errMsg}";
            }
        }

        return [
            'processed' => $processed,
            'sent' => $sent,
            'failed' => $failed,
            'errors' => $errors,
        ];
    }

    /**
     * Manually retry sending a specific failed outbox message.
     */
    public static function retryMessage(int $messageId): array
    {
        $config = self::getSmtpConfig();
        if (empty($config['host']) || empty($config['from_email'])) {
            throw new \RuntimeException('SMTP host and sender email are not configured.');
        }

        $pdo = Db::pdo();
        $outbox = Db::table('email_outbox');
        $stmt = $pdo->prepare("SELECT * FROM {$outbox} WHERE id = ? LIMIT 1");
        $stmt->execute([$messageId]);
        $row = $stmt->fetch();
        if ($row === false) {
            throw new \RuntimeException("Message #{$messageId} not found.");
        }

        try {
            SmtpTransport::send(
                $config,
                (string) $row['to_email'],
                (string) $row['subject'],
                (string) $row['body_text'],
                $row['body_html'] !== null ? (string) $row['body_html'] : null,
                $row['to_name'] !== null ? (string) $row['to_name'] : null
            );

            $pdo->prepare(
                "UPDATE {$outbox} SET status = 'sent', sent_at = UTC_TIMESTAMP(3), attempts = attempts + 1, last_error = NULL WHERE id = ?"
            )->execute([$messageId]);

            return ['success' => true, 'id' => $messageId, 'status' => 'sent'];
        } catch (\Throwable $e) {
            $errMsg = mb_substr($e->getMessage(), 0, 500);
            $pdo->prepare(
                "UPDATE {$outbox} SET status = 'failed', last_error = ?, attempts = attempts + 1 WHERE id = ?"
            )->execute([$errMsg, $messageId]);

            throw new \RuntimeException("Retry failed: {$errMsg}");
        }
    }

    /** @param array<string, mixed> $context */
    public static function enqueue(
        string $template,
        string $toEmail,
        string $subject,
        string $text,
        array $context = [],
        ?string $toName = null,
        ?string $html = null
    ): void {
        try {
            $stmt = Db::pdo()->prepare(
                'INSERT INTO ' . Db::table('email_outbox') . '
                 (to_email, to_name, subject, body_text, body_html, template, context, status, attempts, queued_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, \'queued\', 0, UTC_TIMESTAMP(3))'
            );
            $stmt->execute([
                strtolower(trim($toEmail)),
                $toName,
                $subject,
                $text,
                $html,
                $template,
                $context === [] ? null : json_encode($context, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
            ]);

            // If SMTP is enabled, trigger asynchronous or immediate dispatch
            $config = self::getSmtpConfig();
            if (!empty($config['enabled'])) {
                // Drain small batch inline or via fast shutdown
                register_shutdown_function(static function () {
                    try {
                        Mailer::drain(5);
                    } catch (\Throwable) {}
                });
            }
        } catch (\Throwable $e) {
            Http::logError("mailer enqueue failed ({$template}): " . $e->getMessage());
        }
    }

    /** @param array<string, mixed> $order */
    public static function orderPlaced(array $order, string $email): void
    {
        $items = $order['items'] ?? ($order['lines'] ?? []);
        $currency = (string) ($order['currency'] ?? 'PKR');
        $orderId = (int) $order['id'];
        $orderNum = str_pad((string) $orderId, 6, '0', STR_PAD_LEFT);
        $totalFormatted = Money::norm($order['total']) . ' ' . $currency;
        $payMethod = (string) ($order['payment_method'] ?? 'cod');
        $payRef = (string) ($order['payment_reference'] ?? '');

        // --- Text Version ---
        $textLines = [];
        $htmlItemRows = [];

        foreach ($items as $item) {
            $name = (string) ($item['name'] ?? 'Item');
            $qty = (float) ($item['quantity'] ?? 1);
            $unitPrice = Money::norm($item['unit_price'] ?? 0);
            $lineTotal = bcmul((string) $unitPrice, (string) $qty, 2);

            $textLines[] = sprintf('  %-30s x%-4s %s %s', mb_substr($name, 0, 30), $qty, $lineTotal, $currency);
            $htmlItemRows[] = "<tr>
                <td style=\"padding: 10px; border-bottom: 1px solid #edf2f7;\">" . htmlspecialchars($name) . "</td>
                <td style=\"padding: 10px; border-bottom: 1px solid #edf2f7; text-align: center;\">{$qty}</td>
                <td style=\"padding: 10px; border-bottom: 1px solid #edf2f7; text-align: right;\">" . htmlspecialchars($currency . ' ' . $unitPrice) . "</td>
                <td style=\"padding: 10px; border-bottom: 1px solid #edf2f7; text-align: right; font-weight: 600;\">" . htmlspecialchars($currency . ' ' . $lineTotal) . "</td>
            </tr>";
        }

        $methodLabel = $payMethod === 'bank_transfer' ? 'Direct Bank Transfer (IBFT)' : 'Cash on Delivery (COD)';

        $text = "Thanks for your order with Buttonwalay!\n\n"
            . "Order #{$orderNum}\n"
            . "--------------------------------------------------\n"
            . implode("\n", $textLines) . "\n"
            . "--------------------------------------------------\n"
            . "Subtotal:        " . Money::norm($order['subtotal']) . " {$currency}\n"
            . "Discount:       -" . Money::norm($order['discount'] ?? '0.00') . " {$currency}\n"
            . "Shipping:        " . Money::norm($order['shipping']) . " {$currency}\n"
            . "Tax:             " . Money::norm($order['tax']) . " {$currency}\n"
            . "TOTAL:           {$totalFormatted}\n\n"
            . "Payment Method:  {$methodLabel}\n"
            . ($payRef !== '' ? "Payment Trx/Ref: {$payRef}\n" : '') . "\n";

        if ($payMethod === 'bank_transfer') {
            $text .= "Please transfer the total amount to our bank account:\n"
                . "Bank: Meezan Bank Limited\n"
                . "Account Title: Buttonwalay Pvt Ltd\n"
                . "Account No: 01020304050607\n"
                . "IBAN: PK00MEZN0000000102030405\n"
                . "Reference: Order #{$orderNum}\n\n"
                . "You can also WhatsApp your payment receipt to 03001234567.\n";
        } else {
            $text .= "Please keep the exact cash amount ready for the delivery courier.\n";
        }

        $text .= "\nWe will notify you again once your parcel is packed and dispatched.";

        // --- HTML Version ---
        $htmlItemsTable = implode('', $htmlItemRows);
        $payBoxHtml = '';
        if ($payMethod === 'bank_transfer') {
            $payBoxHtml = "<div style=\"background: #fffaf0; border: 1px solid #feebc8; border-left: 4px solid #dd6b20; padding: 16px; border-radius: 6px; margin: 20px 0;\">
                <strong style=\"color: #c05621; display: block; margin-bottom: 6px;\">Bank Transfer (IBFT) Deposit Instructions:</strong>
                <p style=\"margin: 0; font-size: 14px; color: #4a5568; line-height: 1.6;\">
                    Please transfer <strong>{$totalFormatted}</strong> to our bank account:<br>
                    <strong>Bank:</strong> Meezan Bank Limited<br>
                    <strong>Title:</strong> Buttonwalay Pvt Ltd<br>
                    <strong>Account #:</strong> <code>01020304050607</code><br>
                    <strong>IBAN:</strong> <code>PK00MEZN0000000102030405</code><br>
                    <strong>Reference:</strong> Order #{$orderNum}<br>
                    You can share your payment screenshot on WhatsApp: <strong>03001234567</strong>
                </p>
            </div>";
        } else {
            $payBoxHtml = "<div style=\"background: #f0fff4; border: 1px solid #c6f6d5; border-left: 4px solid #38a169; padding: 14px 16px; border-radius: 6px; margin: 20px 0;\">
                <strong style=\"color: #276749;\">Cash on Delivery (COD):</strong>
                <p style=\"margin: 4px 0 0; font-size: 14px; color: #4a5568;\">
                    Please have exact cash <strong>{$totalFormatted}</strong> ready for the courier rider at the time of delivery.
                </p>
            </div>";
        }

        $hasDiscount = ((float) Money::norm($order['discount'] ?? 0) > 0);
        $hasTax = ((float) Money::norm($order['tax'] ?? 0) > 0);

        $html = "<!DOCTYPE html>
<html>
<head><meta charset=\"UTF-8\"></head>
<body style=\"margin:0; padding:20px; background-color:#f7fafc; font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif; color:#2d3748;\">
    <div style=\"max-width:600px; margin:0 auto; background:#ffffff; border:1px solid #e2e8f0; border-radius:8px; overflow:hidden;\">
        <div style=\"background:#1a1a1a; color:#ffffff; padding:24px; text-align:center;\">
            <h1 style=\"margin:0; font-size:22px; font-weight:600; letter-spacing:0.5px;\">Buttonwalay</h1>
            <p style=\"margin:6px 0 0; font-size:14px; opacity:0.85;\">Order Confirmation #{$orderNum}</p>
        </div>
        <div style=\"padding:24px;\">
            <p style=\"font-size:16px; margin-top:0;\">Thank you for your order! We have received your request and our team is preparing it for dispatch.</p>
            
            {$payBoxHtml}

            <h3 style=\"margin:24px 0 12px; font-size:16px; border-bottom:2px solid #edf2f7; padding-bottom:8px;\">Order Summary</h3>
            <table style=\"width:100%; border-collapse:collapse; font-size:14px;\">
                <thead>
                    <tr style=\"background:#edf2f7; color:#4a5568;\">
                        <th style=\"padding:8px 10px; text-align:left;\">Item</th>
                        <th style=\"padding:8px 10px; text-align:center;\">Qty</th>
                        <th style=\"padding:8px 10px; text-align:right;\">Price</th>
                        <th style=\"padding:8px 10px; text-align:right;\">Total</th>
                    </tr>
                </thead>
                <tbody>
                    {$htmlItemsTable}
                </tbody>
            </table>

            <div style=\"margin-top:16px; text-align:right; font-size:14px; line-height:1.8;\">
                <div>Subtotal: <strong>" . Money::norm($order['subtotal']) . " {$currency}</strong></div>
                " . ($hasDiscount ? "<div>Discount: <strong style=\"color:#e53e3e;\">-" . Money::norm($order['discount']) . " {$currency}</strong></div>" : "") . "
                <div>Shipping: <strong>" . Money::norm($order['shipping']) . " {$currency}</strong></div>
                " . ($hasTax ? "<div>Tax: <strong>" . Money::norm($order['tax']) . " {$currency}</strong></div>" : "") . "
                <div style=\"font-size:18px; font-weight:700; color:#1a1a1a; margin-top:8px; padding-top:8px; border-top:1px solid #e2e8f0;\">Total: {$totalFormatted}</div>
            </div>
            
            <p style=\"margin-top:32px; font-size:13px; color:#718096; text-align:center; border-top:1px solid #edf2f7; padding-top:16px;\">
                Questions about your order? Reply directly to this email or contact our support on WhatsApp.
            </p>
        </div>
    </div>
</body>
</html>";

        self::enqueue(
            'order_placed',
            $email,
            sprintf('Order #%s Confirmed — Buttonwalay', $orderNum),
            $text,
            [
                'order_id' => $orderId,
                'total' => Money::norm($order['total']),
                'currency' => $currency,
                'payment_method' => $payMethod,
            ],
            $order['shipping_address']['full_name'] ?? null,
            $html
        );
    }

    /** @param array<string, mixed> $order */
    public static function orderStatusChanged(array $order, string $email, string $from, string $to): void
    {
        $orderId = (int) $order['id'];
        $orderNum = str_pad((string) $orderId, 6, '0', STR_PAD_LEFT);
        $total = Money::norm($order['total']) . ' ' . (string) ($order['currency'] ?? 'PKR');

        $text = "Assalam-o-Alaikum,\n\n"
            . "Your Order #{$orderNum} status has been updated from \"{$from}\" to \"{$to}\".\n"
            . "Total: {$total}\n\n"
            . "Thank you for shopping with Buttonwalay!\n";

        $html = "<!DOCTYPE html>
<html>
<head><meta charset=\"UTF-8\"></head>
<body style=\"margin:0; padding:20px; background-color:#f7fafc; font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif; color:#2d3748;\">
    <div style=\"max-width:540px; margin:0 auto; background:#ffffff; border:1px solid #e2e8f0; border-radius:8px; overflow:hidden;\">
        <div style=\"background:#1a1a1a; color:#ffffff; padding:20px; text-align:center;\">
            <h2 style=\"margin:0; font-size:20px;\">Order Status Update</h2>
            <p style=\"margin:4px 0 0; opacity:0.85;\">Order #{$orderNum}</p>
        </div>
        <div style=\"padding:24px;\">
            <p style=\"font-size:16px; margin-top:0;\">Your order status has changed:</p>
            <div style=\"background:#edf2f7; padding:16px; border-radius:6px; margin:16px 0; font-size:15px; text-align:center;\">
                <span style=\"color:#718096; text-decoration:line-through;\">{$from}</span>
                <span style=\"margin:0 10px; font-weight:bold;\">&rarr;</span>
                <strong style=\"color:#2e7d32; font-size:17px; text-transform:uppercase;\">{$to}</strong>
            </div>
            <p style=\"font-size:14px; color:#4a5568;\">Order Total: <strong>{$total}</strong></p>
            <p style=\"margin-top:24px; font-size:13px; color:#718096; text-align:center;\">
                Buttonwalay Customer Support
            </p>
        </div>
    </div>
</body>
</html>";

        self::enqueue(
            'order_status_changed',
            $email,
            sprintf('Order #%s Status Update: %s', $orderNum, strtoupper($to)),
            $text,
            [
                'order_id' => $orderId,
                'from' => $from,
                'to' => $to,
                'total' => $order['total'],
            ],
            null,
            $html
        );
    }
}
