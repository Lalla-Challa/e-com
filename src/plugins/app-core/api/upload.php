<?php

declare(strict_types=1);

use AppCore\Auth;
use AppCore\Http;

require_once __DIR__ . '/_bootstrap.php';

/**
 * /api/upload.php
 * Admin-only multipart image upload endpoint.
 * Saves images to /wp-content/uploads/products/YYYY/MM/ and returns their URLs.
 */
try {
    Auth::requireAdmin();

    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
        Http::error(405, 'METHOD_NOT_ALLOWED', 'Only POST is supported.');
    }

    if (empty($_FILES)) {
        Http::error(400, 'NO_FILE', 'No file was uploaded.');
    }

    // Normalize single ('file') or multiple ('files' / 'files[]') uploads
    $rawFiles = [];
    if (isset($_FILES['file'])) {
        $f = $_FILES['file'];
        if (is_array($f['name'])) {
            for ($i = 0, $n = count($f['name']); $i < $n; $i++) {
                $rawFiles[] = [
                    'name' => $f['name'][$i],
                    'tmp_name' => $f['tmp_name'][$i],
                    'error' => $f['error'][$i],
                    'size' => $f['size'][$i],
                ];
            }
        } else {
            $rawFiles[] = $f;
        }
    } elseif (isset($_FILES['files'])) {
        $f = $_FILES['files'];
        if (is_array($f['name'])) {
            for ($i = 0, $n = count($f['name']); $i < $n; $i++) {
                $rawFiles[] = [
                    'name' => $f['name'][$i],
                    'tmp_name' => $f['tmp_name'][$i],
                    'error' => $f['error'][$i],
                    'size' => $f['size'][$i],
                ];
            }
        } else {
            $rawFiles[] = $f;
        }
    } else {
        Http::error(400, 'NO_FILE', 'Expected "file" or "files" field.');
    }

    $allowedMimes = [
        'image/jpeg' => 'jpg',
        'image/png' => 'png',
        'image/webp' => 'webp',
        'image/gif' => 'gif',
    ];
    $maxBytes = 5 * 1024 * 1024; // 5 MB

    $subDir = 'products/' . date('Y/m');
    $wpContentDir = dirname(__DIR__, 3) . '/uploads';
    $targetDir = $wpContentDir . '/' . $subDir;

    if (!is_dir($targetDir) && !@mkdir($targetDir, 0775, true)) {
        Http::error(500, 'UPLOAD_DIR_FAILED', 'Could not create upload directory.');
    }

    $urls = [];
    $finfo = new finfo(FILEINFO_MIME_TYPE);

    foreach ($rawFiles as $file) {
        if ($file['error'] !== UPLOAD_ERR_OK) {
            Http::error(400, 'UPLOAD_ERROR', 'File upload failed with error code ' . $file['error'] . '.');
        }
        if ($file['size'] <= 0 || $file['size'] > $maxBytes) {
            Http::error(400, 'FILE_TOO_LARGE', 'Image must be between 1 byte and 5 MB.');
        }

        $mime = $finfo->file($file['tmp_name']);
        if ($mime === false || !isset($allowedMimes[$mime])) {
            Http::error(400, 'INVALID_FILE_TYPE', 'Only JPG, PNG, WebP, and GIF images are allowed.');
        }

        $ext = $allowedMimes[$mime];
        $filename = 'prod_' . bin2hex(random_bytes(8)) . '.' . $ext;
        $destPath = $targetDir . '/' . $filename;

        if (!move_uploaded_file($file['tmp_name'], $destPath)) {
            Http::error(500, 'SAVE_FAILED', 'Failed to save uploaded image.');
        }

        $urls[] = '/wp-content/uploads/' . $subDir . '/' . $filename;
    }

    Http::created([
        'url' => $urls[0] ?? null,
        'urls' => $urls,
    ]);
} catch (Throwable $e) {
    Http::fail($e);
}
