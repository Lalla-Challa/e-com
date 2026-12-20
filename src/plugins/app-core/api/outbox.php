<?php

declare(strict_types=1);

use AppCore\Auth;
use AppCore\Db;
use AppCore\Http;
use AppCore\Mailer;
use AppCore\Validate;

require_once __DIR__ . '/_bootstrap.php';

/**
 * /api/outbox.php
 * Admin management and inspection of the transactional email queue and SMTP configuration.
 *
 * GET  ?settings=1                — read current SMTP configuration
 * POST ?settings=1                — update SMTP configuration
 * POST ?action=test               — send immediate test email to verify credentials
 * POST ?action=drain              — manually drain queued emails
 * POST ?action=retry&id=N         — retry a specific message
 * GET  ?status=&q=&page=&per_page — list outbox messages
 * GET  ?id=N                      — inspect single message body
 */
try {
    Auth::requireAdmin();
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    $pdo = Db::pdo();
    $outbox = Db::table('email_outbox');

    // ---- SMTP Settings Read / Write ----------------------------------------
    if (isset($_GET['settings']) || ($_GET['action'] ?? '') === 'settings') {
        if ($method === 'GET') {
            $config = Mailer::getSmtpConfig();
            // Mask password for security
            $masked = $config;
            if (!empty($masked['password'])) {
                $masked['has_password'] = true;
                $masked['password'] = '••••••••';
            } else {
                $masked['has_password'] = false;
                $masked['password'] = '';
            }
            Http::ok(['smtp' => $masked]);
        }

        if ($method === 'POST') {
            $body = Validate::jsonBody();
            $updated = Mailer::saveSmtpConfig($body);
            if (!empty($updated['password'])) {
                $updated['has_password'] = true;
                $updated['password'] = '••••••••';
            } else {
                $updated['has_password'] = false;
                $updated['password'] = '';
            }
            Http::ok(['smtp' => $updated, 'message' => 'SMTP settings saved successfully.']);
        }
    }

    // ---- Actions: Test, Drain, Retry ---------------------------------------
    if ($method === 'POST') {
        $body = Validate::jsonBody();
        $action = Validate::str($body['action'] ?? ($_GET['action'] ?? null), 'action', 1, 32);

        if ($action === 'test') {
            $testEmail = Validate::email($body['test_email'] ?? null, 'test_email');
            $customConfig = isset($body['smtp']) && is_array($body['smtp']) ? $body['smtp'] : null;
            $config = $customConfig ?: Mailer::getSmtpConfig();

            if (!empty($customConfig['password']) && $customConfig['password'] === '••••••••') {
                $saved = Mailer::getSmtpConfig();
                $config['password'] = $saved['password'];
            }

            try {
                Mailer::testConnection($config, $testEmail);
                Http::ok([
                    'success' => true,
                    'message' => "Test email successfully delivered to {$testEmail}!",
                ]);
            } catch (\Throwable $e) {
                Http::error(422, 'SMTP_FAILED', 'SMTP delivery failed: ' . $e->getMessage(), ['smtp' => $e->getMessage()]);
            }
        }

        if ($action === 'drain') {
            $result = Mailer::drain(25);
            Http::ok(['drain' => $result, 'message' => "Processed {$result['processed']} emails ({$result['sent']} sent, {$result['failed']} failed)."]);
        }

        if ($action === 'retry') {
            $msgId = Validate::int($body['id'] ?? ($_GET['id'] ?? null), 'id', 1, PHP_INT_MAX);
            \assert($msgId !== null);
            try {
                $result = Mailer::retryMessage($msgId);
                Http::ok(['result' => $result, 'message' => "Email #{$msgId} sent successfully!"]);
            } catch (\Throwable $e) {
                Http::error(422, 'RETRY_FAILED', $e->getMessage());
            }
        }

        Http::error(400, 'UNKNOWN_ACTION', "Unsupported outbox action: {$action}");
    }

    if ($method !== 'GET') {
        Http::error(405, 'METHOD_NOT_ALLOWED', 'Unsupported method.');
    }

    // ---- Inspect single message --------------------------------------------
    $id = isset($_GET['id']) ? Validate::int($_GET['id'], 'id', 1, PHP_INT_MAX) : null;
    if ($id !== null) {
        $stmt = $pdo->prepare('SELECT * FROM ' . $outbox . ' WHERE id = ? LIMIT 1');
        $stmt->execute([$id]);
        $row = $stmt->fetch();
        if ($row === false) {
            Http::error(404, 'NOT_FOUND', 'Message not found.');
        }
        \assert($row !== false);

        Http::ok(['message' => [
            'id' => (int) $row['id'],
            'to_email' => (string) $row['to_email'],
            'to_name' => $row['to_name'] !== null ? (string) $row['to_name'] : null,
            'subject' => (string) $row['subject'],
            'template' => (string) $row['template'],
            'status' => (string) $row['status'],
            'attempts' => (int) $row['attempts'],
            'last_error' => $row['last_error'] !== null ? (string) $row['last_error'] : null,
            'queued_at' => (string) $row['queued_at'],
            'sent_at' => $row['sent_at'] !== null ? (string) $row['sent_at'] : null,
            'body_text' => (string) $row['body_text'],
            'body_html' => $row['body_html'] !== null ? (string) $row['body_html'] : null,
            'context' => $row['context'] !== null ? json_decode((string) $row['context'], true) : null,
        ]]);
    }

    // ---- Message listing ---------------------------------------------------
    $page = Validate::int($_GET['page'] ?? 1, 'page', 1, 100000) ?? 1;
    $perPage = Validate::int($_GET['per_page'] ?? 25, 'per_page', 1, 200) ?? 25;
    $status = isset($_GET['status']) ? Validate::enum($_GET['status'], 'status', ['queued', 'sending', 'sent', 'failed']) : null;
    $q = isset($_GET['q']) ? Validate::str($_GET['q'], 'q', 1, 190) : null;

    $where = '1=1';
    $params = [];
    if ($status !== null) {
        $where .= ' AND status = ?';
        $params[] = $status;
    }
    if ($q !== null) {
        $where .= ' AND (to_email LIKE ? OR subject LIKE ?)';
        $params[] = '%' . $q . '%';
        $params[] = '%' . $q . '%';
    }

    $count = $pdo->prepare('SELECT COUNT(*) FROM ' . $outbox . ' WHERE ' . $where);
    $count->execute($params);
    $total = (int) $count->fetchColumn();

    $stmt = $pdo->prepare(
        'SELECT id, to_email, to_name, subject, template, status, attempts, last_error, queued_at, sent_at
         FROM ' . $outbox . '
         WHERE ' . $where . '
         ORDER BY id DESC LIMIT ' . $perPage . ' OFFSET ' . (($page - 1) * $perPage)
    );
    $stmt->execute($params);

    $items = array_map(static fn (array $r): array => [
        'id' => (int) $r['id'],
        'to_email' => (string) $r['to_email'],
        'to_name' => $r['to_name'] !== null ? (string) $r['to_name'] : null,
        'subject' => (string) $r['subject'],
        'template' => (string) $r['template'],
        'status' => (string) $r['status'],
        'attempts' => (int) $r['attempts'],
        'last_error' => $r['last_error'] !== null ? (string) $r['last_error'] : null,
        'queued_at' => (string) $r['queued_at'],
        'sent_at' => $r['sent_at'] !== null ? (string) $r['sent_at'] : null,
    ], $stmt->fetchAll());

    Http::ok(['messages' => $items], ['page' => $page, 'per_page' => $perPage, 'total' => $total]);
} catch (Throwable $e) {
    Http::fail($e);
}
