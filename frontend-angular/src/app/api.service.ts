import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import {
  DashboardSummary,
  DnsClient,
  DnsClientRequest,
  HourlyCount,
  NetworkTransaction,
  Page,
  TransactionQuery,
  TransactionRequest,
} from './models';

/** Thin wrapper over the Spring Boot REST API (proxied from /api to localhost:8080 in dev). */
@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);
  private readonly base = '/api';

  // ----- DNS clients -----
  listClients(): Observable<DnsClient[]> {
    return this.http.get<DnsClient[]>(`${this.base}/clients`);
  }
  createClient(body: DnsClientRequest): Observable<DnsClient> {
    return this.http.post<DnsClient>(`${this.base}/clients`, body);
  }
  updateClient(id: number, body: DnsClientRequest): Observable<DnsClient> {
    return this.http.put<DnsClient>(`${this.base}/clients/${id}`, body);
  }
  deleteClient(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/clients/${id}`);
  }

  // ----- Network transactions -----
  listTransactions(q: TransactionQuery): Observable<Page<NetworkTransaction>> {
    let params = new HttpParams().set('page', q.page).set('size', q.size).set('sort', q.sort);
    if (q.clientId) params = params.set('clientId', q.clientId);
    if (q.status) params = params.set('status', q.status);
    if (q.protocol) params = params.set('protocol', q.protocol);
    if (q.destination?.trim()) params = params.set('destination', q.destination.trim());
    return this.http.get<Page<NetworkTransaction>>(`${this.base}/transactions`, { params });
  }
  createTransaction(body: TransactionRequest): Observable<NetworkTransaction> {
    return this.http.post<NetworkTransaction>(`${this.base}/transactions`, body);
  }
  updateTransaction(id: number, body: TransactionRequest): Observable<NetworkTransaction> {
    return this.http.put<NetworkTransaction>(`${this.base}/transactions/${id}`, body);
  }
  deleteTransaction(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/transactions/${id}`);
  }

  // ----- Stats -----
  requestsPerHour(hours: number, clientId?: number | null): Observable<HourlyCount[]> {
    let params = new HttpParams().set('hours', hours);
    if (clientId) params = params.set('clientId', clientId);
    return this.http.get<HourlyCount[]>(`${this.base}/stats/requests-per-hour`, { params });
  }
  summary(): Observable<DashboardSummary> {
    return this.http.get<DashboardSummary>(`${this.base}/stats/summary`);
  }
}

/** Pulls a readable message out of a Spring ProblemDetail / error response. */
export function errorMessage(err: unknown): string {
  const e = err as { error?: { detail?: string; message?: string }; message?: string; status?: number };
  if (e?.status === 0) return 'Cannot reach the backend - is Spring Boot running on :8080?';
  return e?.error?.detail ?? e?.error?.message ?? e?.message ?? 'Unexpected error';
}
