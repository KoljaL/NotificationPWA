<?php

$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';

if ($path === '/api' || str_starts_with($path, '/api/')) {
    $apiPath = substr($path, strlen('/api/'));
    if (
        preg_match(
            '#^(?:config\.php|composer\.(?:json|lock)|lib(?:/|$)|data(?:/|$)|data\.sqlite(?:/|$)|vendor(?:/|$))#',
            $apiPath
        )
    ) {
        http_response_code(404);
        exit;
    }

    if ($path === '/api/send.php') {
        require __DIR__ . '/api/send.php';
        return;
    }

    require __DIR__ . '/api/api.php';
    return;
}

$staticPath = preg_match('#^/(?:index\.html|sw\.js|manifest\.webmanifest|js/|css/|img/)#', $path);
$file = $staticPath ? realpath(__DIR__ . $path) : false;
$root = realpath(__DIR__);

if ($file !== false && $root !== false && str_starts_with($file, $root . DIRECTORY_SEPARATOR) && is_file($file)) {
    return false;
}

if (in_array($path, ['/', '/index.html'], true)) {
    require __DIR__ . '/index.html';
    return;
}

http_response_code(404);
echo 'Not Found';
