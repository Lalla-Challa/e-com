<?php

declare(strict_types=1);

namespace AppCore;

/**
 * Lightweight, dependency-free RFC 5321 / RFC 5322 SMTP client.
 * Connects directly to external SMTP servers (Gmail, Brevo, AWS SES, Mailgun, Postmark, cPanel, etc.)
 * using native PHP stream sockets with STARTTLS/SSL, AUTH LOGIN, and multipart MIME support.
 */
final class SmtpTransport
{
    /**
     * Send an email via SMTP.
     *
     * @param array{
     *   host: string,
     *   port: int,
     *   encryption: string,
     *   username?: ?string,
     *   password?: ?string,
     *   from_email: string,
     *   from_name?: ?string,
     *   timeout?: int
     * } $config
     * @throws \RuntimeException on connection or SMTP protocol errors
     */
    public static function send(
        array $config,
        string $toEmail,
        string $subject,
        string $bodyText,
        ?string $bodyHtml = null,
        ?string $toName = null
    ): void {
        $host = trim($config['host'] ?? '');
        $port = (int) ($config['port'] ?? 587);
        $encryption = strtolower(trim((string) ($config['encryption'] ?? 'tls')));
        $username = trim((string) ($config['username'] ?? ''));
        $password = (string) ($config['password'] ?? '');
        $fromEmail = trim((string) ($config['from_email'] ?? ''));
        $fromName = trim((string) ($config['from_name'] ?? 'Store'));
        $timeout = (int) ($config['timeout'] ?? 15);

        if ($host === '') {
            throw new \RuntimeException('SMTP host is required.');
        }
        if ($fromEmail === '' || !filter_var($fromEmail, FILTER_VALIDATE_EMAIL)) {
            throw new \RuntimeException("Invalid sender email: {$fromEmail}");
        }
        if (!filter_var($toEmail, FILTER_VALIDATE_EMAIL)) {
            throw new \RuntimeException("Invalid recipient email: {$toEmail}");
        }

        $scheme = ($encryption === 'ssl') ? 'ssl://' : 'tcp://';
        $target = "{$scheme}{$host}:{$port}";

        $context = stream_context_create([
            'ssl' => [
                'verify_peer' => true,
                'verify_peer_name' => true,
                'allow_self_signed' => false,
            ],
        ]);

        $errno = 0;
        $errstr = '';
        $socket = @stream_socket_client($target, $errno, $errstr, $timeout, STREAM_CLIENT_CONNECT, $context);
        if (!$socket) {
            throw new \RuntimeException("Failed to connect to SMTP server ({$target}): {$errstr} (code {$errno})");
        }

        stream_set_timeout($socket, $timeout);

        try {
            // Read initial greeting (expect 220)
            self::expectCode($socket, [220], 'Connecting to SMTP server');

            // Send EHLO
            $clientDomain = self::resolveClientDomain();
            self::sendCommand($socket, "EHLO {$clientDomain}");
            $ehloResponse = self::expectCode($socket, [250], 'EHLO greeting');

            // Handle STARTTLS if configured
            if ($encryption === 'tls') {
                self::sendCommand($socket, 'STARTTLS');
                self::expectCode($socket, [220], 'STARTTLS command');

                $cryptoMethod = STREAM_CRYPTO_METHOD_TLSv1_2_CLIENT;
                if (defined('STREAM_CRYPTO_METHOD_TLSv1_3_CLIENT')) {
                    $cryptoMethod |= STREAM_CRYPTO_METHOD_TLSv1_3_CLIENT;
                }

                $cryptoOk = stream_socket_enable_crypto($socket, true, $cryptoMethod);
                if (!$cryptoOk) {
                    throw new \RuntimeException('TLS handshake failed during STARTTLS negotiation.');
                }

                // Re-send EHLO after TLS handshake
                self::sendCommand($socket, "EHLO {$clientDomain}");
                self::expectCode($socket, [250], 'EHLO after TLS');
            }

            // Authentication (AUTH LOGIN)
            if ($username !== '' && $password !== '') {
                self::sendCommand($socket, 'AUTH LOGIN');
                self::expectCode($socket, [334], 'AUTH LOGIN request');

                self::sendCommand($socket, base64_encode($username));
                self::expectCode($socket, [334], 'Username credential');

                self::sendCommand($socket, base64_encode($password));
                self::expectCode($socket, [235], 'Password credential / Authentication');
            }

            // MAIL FROM
            self::sendCommand($socket, "MAIL FROM:<{$fromEmail}>");
            self::expectCode($socket, [250], 'MAIL FROM');

            // RCPT TO
            self::sendCommand($socket, "RCPT TO:<{$toEmail}>");
            self::expectCode($socket, [250, 251], 'RCPT TO');

            // DATA
            self::sendCommand($socket, 'DATA');
            self::expectCode($socket, [354], 'DATA start');

            // Build MIME payload
            $rawMime = self::buildMimeMessage($fromEmail, $fromName, $toEmail, $toName, $subject, $bodyText, $bodyHtml);
            
            // Send payload with dot-stuffing and end with \r\n.\r\n
            fwrite($socket, $rawMime . "\r\n.\r\n");
            self::expectCode($socket, [250], 'DATA end / message dispatch');

            // QUIT
            self::sendCommand($socket, 'QUIT');
            @fclose($socket);
        } catch (\Throwable $e) {
            @fclose($socket);
            throw $e;
        }
    }

    private static function sendCommand($socket, string $command): void
    {
        fwrite($socket, $command . "\r\n");
    }

    /**
     * @param list<int> $expectedCodes
     */
    private static function expectCode($socket, array $expectedCodes, string $action): string
    {
        $response = '';
        while (!feof($socket)) {
            $line = fgets($socket, 1024);
            if ($line === false) {
                break;
            }
            $response .= $line;
            // SMTP multiline responses have '-' after status code (e.g. "250-AUTH"), last line has space (e.g. "250 OK")
            if (strlen($line) >= 4 && substr($line, 3, 1) === ' ') {
                break;
            }
        }

        $code = (int) substr($response, 0, 3);
        if (!in_array($code, $expectedCodes, true)) {
            $trimmed = trim($response);
            throw new \RuntimeException("SMTP error during [{$action}]: expected " . implode('/', $expectedCodes) . ", got: {$trimmed}");
        }

        return $response;
    }

    private static function buildMimeMessage(
        string $fromEmail,
        string $fromName,
        string $toEmail,
        ?string $toName,
        string $subject,
        string $bodyText,
        ?string $bodyHtml
    ): string {
        $encodedFrom = ($fromName !== '')
            ? '=?UTF-8?B?' . base64_encode($fromName) . "?= <{$fromEmail}>"
            : "<{$fromEmail}>";

        $encodedTo = ($toName !== null && $toName !== '')
            ? '=?UTF-8?B?' . base64_encode($toName) . "?= <{$toEmail}>"
            : "<{$toEmail}>";

        $encodedSubject = '=?UTF-8?B?' . base64_encode($subject) . '?=';
        $date = date(DATE_RFC2822);
        $messageId = sprintf('<%s.%s@%s>', bin2hex(random_bytes(8)), time(), self::resolveClientDomain());

        $headers = [
            "Date: {$date}",
            "From: {$encodedFrom}",
            "To: {$encodedTo}",
            "Subject: {$encodedSubject}",
            "Message-ID: {$messageId}",
            "X-Mailer: Buttonwalay Store Mailer",
            "MIME-Version: 1.0",
        ];

        if ($bodyHtml !== null && trim($bodyHtml) !== '') {
            $boundary = '=_mime_boundary_' . bin2hex(random_bytes(12));
            $headers[] = "Content-Type: multipart/alternative; boundary=\"{$boundary}\"";

            $dotStuffedText = self::dotStuff($bodyText);
            $dotStuffedHtml = self::dotStuff($bodyHtml);

            $body = "--{$boundary}\r\n"
                . "Content-Type: text/plain; charset=UTF-8\r\n"
                . "Content-Transfer-Encoding: 8bit\r\n\r\n"
                . $dotStuffedText . "\r\n\r\n"
                . "--{$boundary}\r\n"
                . "Content-Type: text/html; charset=UTF-8\r\n"
                . "Content-Transfer-Encoding: 8bit\r\n\r\n"
                . $dotStuffedHtml . "\r\n\r\n"
                . "--{$boundary}--";
        } else {
            $headers[] = "Content-Type: text/plain; charset=UTF-8";
            $headers[] = "Content-Transfer-Encoding: 8bit";
            $body = self::dotStuff($bodyText);
        }

        return implode("\r\n", $headers) . "\r\n\r\n" . $body;
    }

    private static function dotStuff(string $text): string
    {
        $normalized = str_replace(["\r\n", "\r"], "\n", $text);
        $lines = explode("\n", $normalized);
        foreach ($lines as &$line) {
            if (str_starts_with($line, '.')) {
                $line = '.' . $line;
            }
        }
        unset($line);
        return implode("\r\n", $lines);
    }

    private static function resolveClientDomain(): string
    {
        $host = $_SERVER['SERVER_NAME'] ?? ($_SERVER['HTTP_HOST'] ?? 'localhost');
        $clean = preg_replace('/[^a-zA-Z0-9.-]/', '', (string) $host);
        return $clean !== '' ? $clean : 'localhost';
    }
}
