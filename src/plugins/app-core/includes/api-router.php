<?php

declare(strict_types=1);

namespace AppCore;

/**
 * Maps /api/<module>[/<action>] onto the standalone endpoint files in ../api/.
 * Re-enters the API layer without booting WordPress again.
 */
final class ApiRouter
{
    /**
     * Matches both the pretty form (/api/products, /api/auth/login) and the
     * file form (/api/auth.php?action=…). Kept byte-compatible with Vite's
     * dev proxy rewrite so dev and production route identically.
     */
    private const REQUEST_PATTERN = '#^/api/([a-z][a-z0-9_-]*)(?:\.php)?(?:/([a-z-]+))?/?$#';

    /** Modules discovered from disk so a new endpoint can never be forgotten. */
    private static ?array $modules = null;

    /**
     * Entry point for the init-time dispatch: match the request path and hand
     * off. Anything that is not an /api/ path returns and lets WordPress
     * continue booting normally.
     */
    public static function dispatchFromRequest(): void
    {
        $path = parse_url((string) ($_SERVER['REQUEST_URI'] ?? '/'), PHP_URL_PATH);
        if (!\is_string($path) || !str_starts_with($path, '/api/')) {
            return;
        }

        $rest = trim(substr($path, 5), '/');
        if ($rest === '') {
            return;
        }

        $parts = explode('/', $rest);
        $module = preg_replace('/\.php$/', '', $parts[0]);

        if (!\in_array($module, self::modules(), true)) {
            return;
        }

        // Parse REST subpath segments into $_GET parameters:
        // /api/<module>/<id> (e.g. /api/promotions/12, /api/returns/5)
        // /api/<module>/<subresource>/<id> (e.g. /api/tax/classes/2)
        // /api/<module>/<id>/<action> (e.g. /api/purchase-orders/3/receive)
        // /api/<module>/<action> (e.g. /api/auth/login, /api/customer-groups/members)
        if (count($parts) === 2) {
            $second = $parts[1];
            if (is_numeric($second)) {
                if (!isset($_GET['id'])) $_GET['id'] = $second;
            } else {
                if (!isset($_GET['action'])) $_GET['action'] = $second;
                $_GET[$second] = '1';
            }
        } elseif (count($parts) === 3) {
            if (is_numeric($parts[1])) {
                if (!isset($_GET['id'])) $_GET['id'] = $parts[1];
                if (!isset($_GET['action'])) $_GET['action'] = $parts[2];
                $_GET[$parts[2]] = '1';
            } else {
                $_GET[$parts[1]] = '1';
                if (!isset($_GET['action'])) $_GET['action'] = $parts[1];
                if (!isset($_GET['id'])) $_GET['id'] = $parts[2];
            }
        } elseif (count($parts) > 3) {
            for ($i = 1; $i < count($parts); $i += 2) {
                $key = $parts[$i];
                $val = $parts[$i + 1] ?? '1';
                $_GET[$key] = $val;
            }
        }

        self::dispatch($module, $_GET['action'] ?? '');
    }

    public static function dispatch(string $module, string $action): never
    {
        if (!\in_array($module, self::modules(), true)) {
            Http::error(404, 'NOT_FOUND', 'Unknown API module.');
        }

        // The endpoint scripts read $_GET themselves (auth.php switches on
        // ?action=; products.php on ?id/?slug). Only overwrite a path-supplied
        // action; a query-string action (…/auth.php?action=login) must survive.
        if ($action !== '') {
            $_GET['action'] = $action;
        }

        require dirname(__DIR__) . '/api/' . $module . '.php';
        exit;
    }

    /** @return list<string> */
    private static function modules(): array
    {
        if (self::$modules === null) {
            self::$modules = [];
            foreach (glob(dirname(__DIR__) . '/api/*.php') ?: [] as $file) {
                $name = basename($file, '.php');
                if (!str_starts_with($name, '_')) {
                    self::$modules[] = $name;
                }
            }
        }

        return self::$modules;
    }
}
