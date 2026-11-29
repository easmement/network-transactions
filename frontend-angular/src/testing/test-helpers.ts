// Shared fakes for component specs (jsdom has no canvas or matchMedia).
import { Chart } from 'chart.js/auto';

import { ChartFactory } from '../app/dashboard/requests-chart';
import { DnsClient, HourlyCount, NetworkTransaction } from '../app/models';

export interface FakeMediaQuery {
  matches: boolean;
  listeners: (() => void)[];
  addEventListener: (type: string, fn: () => void) => void;
  removeEventListener: (type: string, fn: () => void) => void;
  fire: () => void;
}

/** Installs a controllable window.matchMedia and returns the query object it hands out. */
export function stubMatchMedia(): FakeMediaQuery {
  const mql: FakeMediaQuery = {
    matches: false,
    listeners: [],
    addEventListener: (_t, fn) => mql.listeners.push(fn),
    removeEventListener: (_t, fn) => (mql.listeners = mql.listeners.filter((l) => l !== fn)),
    fire: () => mql.listeners.forEach((l) => l()),
  };
  Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: () => mql });
  return mql;
}

export interface FakeChart {
  data: { labels: unknown[]; datasets: { data: unknown[] }[] };
  update: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
}

/** A chart factory that records every chart it "creates" instead of drawing on a canvas. */
export function fakeChartFactory(): { factory: ChartFactory; charts: FakeChart[] } {
  const charts: FakeChart[] = [];
  const factory: ChartFactory = (_canvas, config) => {
    const chart: FakeChart = {
      data: {
        labels: [...(config.data.labels ?? [])],
        datasets: [{ data: [...config.data.datasets[0].data] }],
      },
      update: vi.fn(),
      destroy: vi.fn(),
    };
    charts.push(chart);
    return chart as unknown as Chart<'line'>;
  };
  return { factory, charts };
}

export const CLIENTS: DnsClient[] = [
  {
    id: 1,
    hostname: 'ws-atlas-014.hq.orbitalforge.example',
    ipAddress: '10.20.1.14',
    department: 'Engineering',
    location: 'HQ Floor 3',
    active: true,
    createdAt: '2026-03-01T08:00:00',
  },
  {
    id: 2,
    hostname: 'kiosk-iris-01.lobby.orbitalforge.example',
    ipAddress: '10.30.9.1',
    department: null,
    location: null,
    active: false,
    createdAt: '2026-04-01T08:00:00',
  },
];

export const TRANSACTIONS: NetworkTransaction[] = [
  {
    id: 10,
    clientId: 1,
    clientHostname: CLIENTS[0].hostname,
    timestamp: '2026-11-29T09:15:00',
    protocol: 'HTTPS',
    destinationHost: 'api.cloudnimbus.example',
    destinationIp: '203.0.113.10',
    destinationPort: 443,
    bytesSent: 2048,
    bytesReceived: 512000,
    latencyMs: 80,
    status: 'SUCCESS',
  },
  {
    id: 11,
    clientId: 2,
    clientHostname: CLIENTS[1].hostname,
    timestamp: '2026-11-29T09:20:00',
    protocol: 'DNS',
    destinationHost: 'ns1.resolvr.example',
    destinationIp: null,
    destinationPort: 53,
    bytesSent: 60,
    bytesReceived: 0,
    latencyMs: 12000,
    status: 'TIMEOUT',
  },
];

export const SERIES: HourlyCount[] = [
  { hour: '2026-11-29T07:00:00', count: 40 },
  { hour: '2026-11-29T08:00:00', count: 120 },
  { hour: '2026-11-29T09:00:00', count: 90 },
];
