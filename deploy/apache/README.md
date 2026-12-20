# Nault PWA on Apache 2.4

Serve only trusted scripts on the PWA origin. Any executable
file on this origin is trusted by script-src. Keep uploads separate and enforce JSON MIME types and nosniff on APIs.

1. Inspect the active configuration with `sudo apache2ctl -S` and
   `sudo apache2ctl -t -D DUMP_INCLUDES`. Check for existing security headers
   in the site, proxy and .htaccess. Preserve any stronger restrictions.
2. Build with `npm run wallet:build` and deploy the complete dist directory
   using the usual release procedure. Direct ng build skips the CSP wrapper.
   Keep the SPA fallback to /index.html for deep links, not the GitHub Pages
   404.html inline redirect. Serve index.html, ngsw.json and ngsw-worker.js
   with revalidation. Never edit the generated HTML after hashing.
3. Enable mod_headers with `sudo a2enmod headers`. From the repository run
   `sudo install -m 0644 deploy/apache/nault-csp.conf /etc/apache2/nault-csp.conf`.
   In nault-ssl.conf, include it inside the existing static Directory block. Keep the two Web Push includes at VirtualHost scope so proxied responses retain their own policies.

   ```apache
   <Directory /var/www/nault/current>
       Options -Indexes +FollowSymLinks
       AllowOverride None
       Require all granted
       FallbackResource /index.html
       Include /etc/apache2/nault-csp.conf
   </Directory>
   ```

4. Run `sudo apache2ctl configtest && sudo systemctl reload apache2`.
   Verify one CSP including frame-ancestors and one Referrer-Policy on each response.

   ```sh
   for route in / /index.html /configure-wallet /ngsw-worker.js; do
     curl -fsS -D - -o /dev/null "https://twister32.changeip.org$route"
   done
   ```

5. Check a fresh browser profile and an existing PWA after service worker
   activation and reload. Test offline unlock with a disposable wallet, QR,
   PoW, custom RPC and WebSocket. Never clear a user's wallet storage.
   For rollback restore the previous VirtualHost and release together,
   repeat configtest and reload, and allow cached clients to update.

The build embeds the same policy except frame-ancestors, which requires HTTP.
Previously cached responses can retain old headers until refreshed. Deploy
the header alongside the new release. Electron and development builds are unchanged.

Angular and UIkit use inline styles. WASM compilation is allowed without JS eval.
HTTPS and WSS destinations remain open for user-selected endpoints, so CSP
cannot prevent all data exfiltration. Plain HTTP and WS are limited to localhost
and 127.0.0.1. Use localhost instead of literal IPv6 loopback, which CSP host
sources cannot express reliably. Natricon and Nano badges are image exceptions.
