import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';

import { ApiService, errorMessage } from '../api.service';
import { formatBytes, formatHour } from '../format';
import { DashboardSummary, DnsClient, HourlyCount, NetworkTransaction } from '../models';
import { RequestsChart } from './requests-chart';

@Component({
  selector: 'app-dashboard-page',
  imports: [RequestsChart, FormsModule, DecimalPipe, DatePipe, RouterLink],
  template: `
    <h1>Dashboard</h1>

    @if (error()) {
      <div class="alert" role="alert">{{ error() }}</div>
    }

    @if (summary(); as s) {
      <section class="tiles">
        <div class="tile"><div class="tile-label">DNS clients</div><div class="tile-value">{{ s.clientCount | number }}</div></div>
        <div class="tile"><div class="tile-label">Transactions</div><div class="tile-value">{{ s.transactionCount | number }}</div></div>
        <div class="tile">
          <div class="tile-label">Failure rate</div>
          <div class="tile-value">{{ failureRate() | number: '1.1-1' }}%</div>
          <div class="tile-sub">{{ s.failureCount | number }} failed</div>
        </div>
        <div class="tile"><div class="tile-label">Data transferred</div><div class="tile-value">{{ bytes(s.totalBytes) }}</div></div>
        <div class="tile"><div class="tile-label">Avg latency</div><div class="tile-value">{{ s.averageLatencyMs | number: '1.0-1' }} ms</div></div>
      </section>
    }

    <section class="card">
      <div class="card-head">
        <div>
          <h2>Requests per hour</h2>
          <p class="muted">
            {{ totalInRange() | number }} requests in the last {{ hours() }} h
            @if (peak(); as p) { · peak {{ p.count | number }} at {{ hourLabel(p.hour) }} }
          </p>
        </div>
        <div class="filters">
          <div class="segmented" role="group" aria-label="Time range">
            @for (h of ranges; track h) {
              <button type="button" [class.on]="hours() === h" (click)="setHours(h)">{{ h }}h</button>
            }
          </div>
          <select [ngModel]="clientId()" (ngModelChange)="setClient($event)" aria-label="Filter by client">
            <option [ngValue]="null">All clients</option>
            @for (c of clients(); track c.id) {
              <option [ngValue]="c.id">{{ c.hostname }}</option>
            }
          </select>
          <button type="button" class="link" (click)="showTable.set(!showTable())">
            {{ showTable() ? 'Show chart' : 'Show table' }}
          </button>
        </div>
      </div>

      @if (showTable()) {
        <div class="table-wrap short">
          <table>
            <thead><tr><th>Hour</th><th class="num">Requests</th></tr></thead>
            <tbody>
              @for (r of series(); track r.hour) {
                <tr><td>{{ hourLabel(r.hour) }}</td><td class="num">{{ r.count | number }}</td></tr>
              }
            </tbody>
          </table>
        </div>
      } @else {
        <app-requests-chart [data]="series()" />
      }
    </section>

    <section class="card">
      <div class="card-head">
        <h2>Latest transactions</h2>
        <a routerLink="/transactions">View all →</a>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr><th>Time</th><th>Client</th><th>Protocol</th><th>Destination</th><th class="num">Latency</th><th>Status</th></tr>
          </thead>
          <tbody>
            @for (t of latest(); track t.id) {
              <tr>
                <td>{{ t.timestamp | date: 'MMM d, HH:mm:ss' }}</td>
                <td class="mono">{{ t.clientHostname }}</td>
                <td>{{ t.protocol }}</td>
                <td class="mono">{{ t.destinationHost }}:{{ t.destinationPort }}</td>
                <td class="num">{{ t.latencyMs | number }} ms</td>
                <td><span class="badge" [attr.data-status]="t.status">{{ t.status }}</span></td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    </section>
  `,
})
export class DashboardPage implements OnInit {
  private readonly api = inject(ApiService);

  readonly ranges = [24, 48, 72] as const;
  readonly hours = signal<number>(48);
  readonly clientId = signal<number | null>(null);
  readonly showTable = signal(false);

  readonly summary = signal<DashboardSummary | null>(null);
  readonly clients = signal<DnsClient[]>([]);
  readonly series = signal<HourlyCount[]>([]);
  readonly latest = signal<NetworkTransaction[]>([]);
  readonly error = signal<string | null>(null);

  readonly totalInRange = computed(() => this.series().reduce((sum, r) => sum + r.count, 0));
  readonly peak = computed(() =>
    this.series().reduce<HourlyCount | null>((best, r) => (!best || r.count > best.count ? r : best), null),
  );
  readonly failureRate = computed(() => {
    const s = this.summary();
    return s && s.transactionCount ? (100 * s.failureCount) / s.transactionCount : 0;
  });

  readonly bytes = formatBytes;
  readonly hourLabel = formatHour;

  ngOnInit(): void {
    forkJoin({
      summary: this.api.summary(),
      clients: this.api.listClients(),
      latest: this.api.listTransactions({ page: 0, size: 10, sort: 'timestamp,desc' }),
    }).subscribe({
      next: ({ summary, clients, latest }) => {
        this.summary.set(summary);
        this.clients.set(clients);
        this.latest.set(latest.content);
      },
      error: (e) => this.error.set(errorMessage(e)),
    });
    this.loadSeries();
  }

  setHours(h: number): void {
    this.hours.set(h);
    this.loadSeries();
  }

  setClient(id: number | null): void {
    this.clientId.set(id);
    this.loadSeries();
  }

  private loadSeries(): void {
    this.api.requestsPerHour(this.hours(), this.clientId()).subscribe({
      next: (rows) => this.series.set(rows),
      error: (e) => this.error.set(errorMessage(e)),
    });
  }
}
