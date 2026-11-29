import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { ApiService, errorMessage } from './api.service';
import { DnsClientRequest, TransactionRequest } from './models';

describe('ApiService', () => {
  let api: ApiService;
  let http: HttpTestingController;

  const client: DnsClientRequest = {
    hostname: 'ws-1.example',
    ipAddress: '10.0.0.1',
    department: null,
    location: null,
    active: true,
  };
  const tx: TransactionRequest = {
    clientId: 1,
    timestamp: '2026-11-29T10:00',
    protocol: 'DNS',
    destinationHost: 'ns1.example',
    destinationIp: null,
    destinationPort: 53,
    bytesSent: 1,
    bytesReceived: 2,
    latencyMs: 3,
    status: 'SUCCESS',
  };

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    api = TestBed.inject(ApiService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('lists, creates, updates and deletes clients', () => {
    api.listClients().subscribe();
    expect(http.expectOne({ method: 'GET', url: '/api/clients' })).toBeTruthy();

    api.createClient(client).subscribe();
    expect(http.expectOne({ method: 'POST', url: '/api/clients' }).request.body).toEqual(client);

    api.updateClient(7, client).subscribe();
    expect(http.expectOne({ method: 'PUT', url: '/api/clients/7' }).request.body).toEqual(client);

    api.deleteClient(7).subscribe();
    http.expectOne({ method: 'DELETE', url: '/api/clients/7' });
  });

  it('lists transactions with paging only when no filters are set', () => {
    api.listTransactions({ page: 2, size: 10, sort: 'timestamp,desc', destination: '   ' }).subscribe();
    const req = http.expectOne((r) => r.url === '/api/transactions');
    expect(req.request.params.keys().sort()).toEqual(['page', 'size', 'sort']);
    expect(req.request.params.get('page')).toBe('2');
    expect(req.request.params.get('sort')).toBe('timestamp,desc');
  });

  it('adds every filter that is set, trimming the destination', () => {
    api
      .listTransactions({
        page: 0,
        size: 25,
        sort: 'latencyMs,asc',
        clientId: 3,
        status: 'TIMEOUT',
        protocol: 'DNS',
        destination: '  resolvr ',
      })
      .subscribe();
    const params = http.expectOne((r) => r.url === '/api/transactions').request.params;
    expect(params.get('clientId')).toBe('3');
    expect(params.get('status')).toBe('TIMEOUT');
    expect(params.get('protocol')).toBe('DNS');
    expect(params.get('destination')).toBe('resolvr');
  });

  it('creates, updates and deletes transactions', () => {
    api.createTransaction(tx).subscribe();
    expect(http.expectOne({ method: 'POST', url: '/api/transactions' }).request.body).toEqual(tx);

    api.updateTransaction(9, tx).subscribe();
    http.expectOne({ method: 'PUT', url: '/api/transactions/9' });

    api.deleteTransaction(9).subscribe();
    http.expectOne({ method: 'DELETE', url: '/api/transactions/9' });
  });

  it('requests hourly counts with an optional client filter', () => {
    api.requestsPerHour(24).subscribe();
    const all = http.expectOne((r) => r.url === '/api/stats/requests-per-hour');
    expect(all.request.params.get('hours')).toBe('24');
    expect(all.request.params.has('clientId')).toBe(false);

    api.requestsPerHour(48, 5).subscribe();
    const one = http.expectOne((r) => r.url === '/api/stats/requests-per-hour');
    expect(one.request.params.get('clientId')).toBe('5');
  });

  it('fetches the summary', () => {
    api.summary().subscribe();
    http.expectOne({ method: 'GET', url: '/api/stats/summary' });
  });
});

describe('errorMessage', () => {
  it('explains an unreachable backend', () => {
    expect(errorMessage({ status: 0 })).toContain('Cannot reach the backend');
  });

  it('prefers the problem-detail text, then the error message, then the top-level message', () => {
    expect(errorMessage({ status: 409, error: { detail: 'Hostname already exists' } })).toBe('Hostname already exists');
    expect(errorMessage({ status: 500, error: { message: 'Boom' } })).toBe('Boom');
    expect(errorMessage({ status: 500, message: 'Http failure' })).toBe('Http failure');
  });

  it('falls back to a generic message', () => {
    expect(errorMessage({})).toBe('Unexpected error');
    expect(errorMessage(null)).toBe('Unexpected error');
  });
});
