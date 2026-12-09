<?php

$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);

if (str_starts_with($path, '/api/')) {
    require __DIR__ . '/api.php';
    return;
}

$publicAssets = [
    '/manifest.webmanifest',
    '/apple-touch-icon.png',
    '/icon.svg',
    '/pwa-192x192.png',
    '/pwa-512x512.png',
    '/pwa-maskable-512x512.png',
];

if (in_array($path, $publicAssets, true)) {
    $publicFile = __DIR__ . '/public' . $path;
    if (is_file($publicFile)) {
        $types = [
            'webmanifest' => 'application/manifest+json',
            'png' => 'image/png',
            'svg' => 'image/svg+xml',
        ];
        $extension = pathinfo($publicFile, PATHINFO_EXTENSION);
        header('Content-Type: ' . ($types[$extension] ?? 'application/octet-stream'));
        readfile($publicFile);
        return;
    }
}

$file = realpath(__DIR__ . $path);
if ($file !== false && str_starts_with($file, __DIR__) && is_file($file)) {
    return false;
}

require __DIR__ . '/index.html';
