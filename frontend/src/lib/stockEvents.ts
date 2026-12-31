import { useEffect, useState } from 'react';
import type { StockEvent } from '../lib/types';

// SSE stok: EventSource ke /api/events (cookie sesi). Tenant lewat ?tenant= bila ada,
// retry backoff seperti stock-events.js v1. Callback disimpan di ref agar tidak reconnect terus.
export function useProductStockEvents(onStock: (ev: StockEvent) => void) {
  const [handler] = useState(() => ({ fn: onStock }));
  handler.fn = onStock;

  useEffect(() => {
    let source: EventSource | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let failures = 0;
    let stopped = false;

    const tenantParam = () => {
      try {
        return localStorage.getItem('tenant') || '';
      } catch {
        return '';
      }
    };

    const scheduleRetry = () => {
      if (stopped || timer) return;
      const delay = Math.min(15000, 1000 * Math.pow(2, Math.min(failures, 4)));
      timer = setTimeout(() => {
        timer = null;
        connect();
      }, delay);
    };

    const connect = () => {
      if (stopped || source) return;
      const tenant = tenantParam();
      const url = tenant ? `/api/events?tenant=${encodeURIComponent(tenant)}` : '/api/events';
      try {
        source = new EventSource(url, { withCredentials: true });
      } catch {
        failures += 1;
        scheduleRetry();
        return;
      }
      source.addEventListener('stock', (event) => {
        failures = 0;
        try {
          const ev = JSON.parse((event as MessageEvent<string>).data) as StockEvent;
          handler.fn(ev);
        } catch {
          /* abaikan frame rusak */
        }
      });
      source.onerror = () => {
        failures += 1;
        if (source) {
          source.close();
          source = null;
        }
        scheduleRetry();
      };
    };

    connect();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      if (source) source.close();
    };
  }, [handler]);
}
