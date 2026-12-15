import { recordDiagnostic } from './diagnostic-report';
import { Injectable } from '@angular/core';
import { HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';
import { secureEndpoint } from './endpoint-policy';

// XHR follows redirects automatically. Fetch lets us reject them BEFORE another
// endpoint receives a wallet query or its Authorization header.
@Injectable({ providedIn: 'root' })
export class RpcTransportService {
  private readonly diagnosticFailures = new Set<'rpc' | 'pow'>();
  post(url: string, payload: any, options: { headers?: HttpHeaders }): Observable<any> {
    return new Observable(observer => {
      const controller = new AbortController();
      const headers = new Headers({ 'Content-Type': 'application/json' });
      const rpcHeaders = options.headers;
      if (rpcHeaders) {
        rpcHeaders.keys().forEach(key => {
          const value = rpcHeaders.get(key);
          if (value !== null) headers.set(key, value);
        });
      }
      // Distinguish a fetch rejection before any HTTP response (DNS, TLS,
      // connection refusal, browser network error) from an invalid response.
      // Browser engines and Electron can report these as different error
      // classes; the absence of an HTTP response is the reliable boundary.
      let receivedResponse = false;
      const kind = payload?.action === 'work_generate' ? 'pow' : 'rpc';
      const failure = (type: 'http' | 'network' | 'invalid', status?: number) => {
        this.diagnosticFailures.add(kind);
        if (type === 'http') recordDiagnostic(kind === 'pow' ? 'pow-http-failed' : 'rpc-http-failed', status);
        else if (type === 'network') recordDiagnostic(kind === 'pow' ? 'pow-network-failed' : 'rpc-network-failed');
        else recordDiagnostic(kind === 'pow' ? 'pow-invalid-response' : 'rpc-invalid-response');
      };
      fetch(secureEndpoint(url, 'rpc'), {
        method: 'POST', body: JSON.stringify(payload), headers,
        redirect: 'error', credentials: 'omit', cache: 'no-store',
        referrerPolicy: 'no-referrer', signal: controller.signal
      }).then(async response => {
        receivedResponse = true;
        let body: any;
        try { body = await response.json(); } catch (_) {
          // Gateways often return 502/503/504 with an HTML error page.
          // Preserve the HTTP status so ApiService can rotate to another node.
          // Only malformed successful replies are validation failures.
          if (!response.ok) {
            if (!controller.signal.aborted) failure('http', response.status);
            throw { status: response.status, error: 'Non-JSON HTTP error response' };
          }
          if (!controller.signal.aborted) failure('invalid');
          throw { status: response.status, isValidationFailure: true };
        }
        if (!response.ok) {
          if (!controller.signal.aborted) failure('http', response.status);
          // A Nano RPC action refusal is not a node outage even if a proxy
          // wraps it in HTTP 5xx. Conversely, gateways can return a JSON
          // { error: "Bad Gateway" } body: that is transport failure, not
          // an unsupported Nano RPC action. Keep the HTTP status in both
          // cases so ApiService can make the correct failover decision.
          const errorMessage = body !== null && typeof body === 'object' &&
            typeof body.error === 'string' ? body.error : null;
          // Some Node.js proxies wrap an upstream socket/DNS failure in
          // HTTP 500 { error: "FetchError: ... reason: connect ECONNREFUSED ..." }.
          // Require a transport syscall and an explicit network errno; a
          // generic APIError or an unrelated Nano RPC error is not enough.
          const upstreamNetworkError = /\b(?:connect|read|write|getaddrinfo|lookup)\s+(?:ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|EHOSTUNREACH|ENETUNREACH|EAI_AGAIN|EPIPE)\b/i;
          const gatewayResponse = response.status >= 500 && response.status < 600 && errorMessage !== null &&
            (/\b(?:gateway|service(?: temporarily)? unavailable|upstream(?: connect| request| server| timed| timeout)|proxy error)\b/i
              .test(errorMessage) || upstreamNetworkError.test(errorMessage));
          throw { status: response.status, error: body,
            isRpcError: errorMessage !== null && !gatewayResponse };
        }
        // A valid HTTP/JSON reply is not proof of wallet/PoW success.
        if (!controller.signal.aborted && body !== null && typeof body === 'object' && !body.error &&
            this.diagnosticFailures.delete(kind)) {
          recordDiagnostic(kind === 'pow' ? 'pow-response-restored' : 'rpc-response-restored');
        }
        observer.next(body);
        observer.complete();
      }).catch(error => {
        if (!receivedResponse) {
          if (!controller.signal.aborted) failure('network');
          observer.error({ status: 0, error: 'RPC network failure before HTTP response', cause: error });
        } else {
          observer.error(error);
        }
      });
      return () => controller.abort();
    });
  }
}
