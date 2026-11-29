import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';

import { ApiService, errorMessage } from '../api.service';
import { formatBytes, nowLocalInput, toLocalInput } from '../format';
import {
  DnsClient,
  NetworkTransaction,
  PROTOCOLS,
  Page,
  Protocol,
  STATUSES,
  TransactionQuery,
  TransactionRequest,
  TransactionStatus,
} from '../models';

const SORTABLE: { key: string; label: string; num?: boolean }[] = [
  { key: 'id', label: 'ID', num: true },
  { key: 'timestamp', label: 'Time' },
  { key: 'client.hostname', label: 'Client (DNS name)' },
  { key: 'protocol', label: 'Protocol' },
  { key: 'destinationHost', label: 'Destination' },
  { key: 'bytesSent', label: 'Sent', num: true },
  { key: 'bytesReceived', label: 'Received', num: true },
  { key: 'latencyMs', label: 'Latency', num: true },
  { key: 'status', label: 'Status' },
];

@Component({
  selector: 'app-transactions-page',
  imports: [FormsModule, ReactiveFormsModule, DatePipe, DecimalPipe],
  template: `
    <div class="page-head">
      <h1>Network Transactions</h1>
      <button type="button" class="primary" (click)="openNew()">+ New transaction</button>
    </div>

    <div class="filters bar">
      <select [(ngModel)]="query.clientId" (ngModelChange)="search()" aria-label="Client">
        <option [ngValue]="null">All clients</option>
        @for (c of clients(); track c.id) {
          <option [ngValue]="c.id">{{ c.hostname }}</option>
        }
      </select>
      <select [(ngModel)]="query.protocol" (ngModelChange)="search()" aria-label="Protocol">
        <option value="">All protocols</option>
        @for (p of protocols; track p) { <option [value]="p">{{ p }}</option> }
      </select>
      <select [(ngModel)]="query.status" (ngModelChange)="search()" aria-label="Status">
        <option value="">All statuses</option>
        @for (s of statuses; track s) { <option [value]="s">{{ s }}</option> }
      </select>
      <input type="search" placeholder="Destination host contains…" [(ngModel)]="query.destination"
             (keyup.enter)="search()" (search)="search()" aria-label="Destination" />
    </div>

    @if (error()) {
      <div class="alert" role="alert">{{ error() }}</div>
    }

    <section class="card">
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              @for (col of columns; track col.key) {
                <th [class.num]="col.num">
                  <button type="button" class="sort" (click)="sortBy(col.key)">
                    {{ col.label }}{{ sortIndicator(col.key) }}
                  </button>
                </th>
              }
              <th></th>
            </tr>
          </thead>
          <tbody>
            @for (t of page()?.content ?? []; track t.id) {
              <tr>
                <td class="num">{{ t.id }}</td>
                <td>{{ t.timestamp | date: 'MMM d, HH:mm:ss' }}</td>
                <td class="mono">{{ t.clientHostname }}</td>
                <td>{{ t.protocol }}</td>
                <td class="mono">{{ t.destinationHost }}:{{ t.destinationPort }}</td>
                <td class="num">{{ bytes(t.bytesSent) }}</td>
                <td class="num">{{ bytes(t.bytesReceived) }}</td>
                <td class="num">{{ t.latencyMs | number }} ms</td>
                <td><span class="badge" [attr.data-status]="t.status">{{ t.status }}</span></td>
                <td class="actions">
                  <button type="button" (click)="edit(t)">Edit</button>
                  <button type="button" class="danger" (click)="remove(t)">Delete</button>
                </td>
              </tr>
            } @empty {
              <tr><td colspan="10" class="muted center">No transactions match.</td></tr>
            }
          </tbody>
        </table>
      </div>

      @if (page(); as p) {
        <div class="pager">
          <span class="muted">{{ p.totalElements | number }} transactions · page {{ p.page + 1 }} of {{ p.totalPages || 1 }}</span>
          <div>
            <select [(ngModel)]="query.size" (ngModelChange)="search()" aria-label="Page size">
              @for (s of [10, 25, 50, 100]; track s) { <option [ngValue]="s">{{ s }} / page</option> }
            </select>
            <button type="button" [disabled]="p.page === 0" (click)="go(0)">«</button>
            <button type="button" [disabled]="p.page === 0" (click)="go(p.page - 1)">‹ Prev</button>
            <button type="button" [disabled]="p.page + 1 >= p.totalPages" (click)="go(p.page + 1)">Next ›</button>
            <button type="button" [disabled]="p.page + 1 >= p.totalPages" (click)="go(p.totalPages - 1)">»</button>
          </div>
        </div>
      }
    </section>

    @if (editing() !== undefined) {
      <div class="modal-backdrop" (click)="close()">
        <form class="modal" [formGroup]="form" (ngSubmit)="save()" (click)="$event.stopPropagation()">
          <h2>{{ editing() ? 'Edit transaction #' + editing()!.id : 'New transaction' }}</h2>
          <div class="row">
            <label>Client
              <select formControlName="clientId">
                @for (c of clients(); track c.id) { <option [ngValue]="c.id">{{ c.hostname }}</option> }
              </select>
            </label>
            <label>Timestamp <input type="datetime-local" step="1" formControlName="timestamp" /></label>
          </div>
          <div class="row">
            <label>Protocol
              <select formControlName="protocol">
                @for (p of protocols; track p) { <option [value]="p">{{ p }}</option> }
              </select>
            </label>
            <label>Status
              <select formControlName="status">
                @for (s of statuses; track s) { <option [value]="s">{{ s }}</option> }
              </select>
            </label>
          </div>
          <div class="row">
            <label>Destination host <input formControlName="destinationHost" placeholder="api.cloudnimbus.example" /></label>
            <label>Destination IP <input formControlName="destinationIp" placeholder="203.0.113.10" /></label>
          </div>
          <div class="row four">
            <label>Port <input type="number" formControlName="destinationPort" /></label>
            <label>Bytes sent <input type="number" formControlName="bytesSent" /></label>
            <label>Bytes received <input type="number" formControlName="bytesReceived" /></label>
            <label>Latency (ms) <input type="number" formControlName="latencyMs" /></label>
          </div>
          @if (formError()) {
            <div class="alert">{{ formError() }}</div>
          }
          <div class="modal-actions">
            <button type="button" (click)="close()">Cancel</button>
            <button type="submit" class="primary" [disabled]="form.invalid || saving()">Save</button>
          </div>
        </form>
      </div>
    }
  `,
})
export class TransactionsPage implements OnInit {
  private readonly api = inject(ApiService);
  private readonly fb = inject(FormBuilder).nonNullable;

  readonly columns = SORTABLE;
  readonly protocols = PROTOCOLS;
  readonly statuses = STATUSES;
  readonly bytes = formatBytes;

  query: TransactionQuery = {
    page: 0,
    size: 25,
    sort: 'timestamp,desc',
    clientId: null,
    status: '',
    protocol: '',
    destination: '',
  };

  readonly clients = signal<DnsClient[]>([]);
  readonly page = signal<Page<NetworkTransaction> | null>(null);
  readonly error = signal<string | null>(null);
  readonly formError = signal<string | null>(null);
  readonly saving = signal(false);
  /** undefined = closed, null = creating, otherwise editing that row */
  readonly editing = signal<NetworkTransaction | null | undefined>(undefined);

  readonly form = this.fb.group({
    clientId: [0, [Validators.required, Validators.min(1)]],
    timestamp: [''],
    protocol: ['HTTPS' as Protocol, Validators.required],
    status: ['SUCCESS' as TransactionStatus, Validators.required],
    destinationHost: ['', Validators.required],
    destinationIp: [''],
    destinationPort: [443, [Validators.required, Validators.min(1), Validators.max(65535)]],
    bytesSent: [0, [Validators.required, Validators.min(0)]],
    bytesReceived: [0, [Validators.required, Validators.min(0)]],
    latencyMs: [0, [Validators.required, Validators.min(0)]],
  });

  ngOnInit(): void {
    this.api.listClients().subscribe({
      next: (c) => this.clients.set(c),
      error: (e) => this.error.set(errorMessage(e)),
    });
    this.load();
  }

  search(): void {
    this.query.page = 0;
    this.load();
  }

  go(page: number): void {
    this.query.page = page;
    this.load();
  }

  sortBy(key: string): void {
    const [cur, dir] = this.query.sort.split(',');
    this.query.sort = `${key},${cur === key && dir === 'desc' ? 'asc' : 'desc'}`;
    this.search();
  }

  sortIndicator(key: string): string {
    const [cur, dir] = this.query.sort.split(',');
    return cur === key ? (dir === 'desc' ? ' ▼' : ' ▲') : '';
  }

  load(): void {
    this.api.listTransactions(this.query).subscribe({
      next: (p) => {
        this.page.set(p);
        this.error.set(null);
      },
      error: (e) => this.error.set(errorMessage(e)),
    });
  }

  openNew(): void {
    this.form.reset({
      clientId: this.clients()[0]?.id ?? 0,
      timestamp: nowLocalInput(),
      protocol: 'HTTPS',
      status: 'SUCCESS',
      destinationHost: '',
      destinationIp: '',
      destinationPort: 443,
      bytesSent: 0,
      bytesReceived: 0,
      latencyMs: 0,
    });
    this.formError.set(null);
    this.editing.set(null);
  }

  edit(t: NetworkTransaction): void {
    this.form.reset({
      clientId: t.clientId,
      timestamp: toLocalInput(t.timestamp),
      protocol: t.protocol,
      status: t.status,
      destinationHost: t.destinationHost,
      destinationIp: t.destinationIp ?? '',
      destinationPort: t.destinationPort,
      bytesSent: t.bytesSent,
      bytesReceived: t.bytesReceived,
      latencyMs: t.latencyMs,
    });
    this.formError.set(null);
    this.editing.set(t);
  }

  close(): void {
    this.editing.set(undefined);
  }

  save(): void {
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    const body: TransactionRequest = { ...v, timestamp: v.timestamp || nowLocalInput() };
    const current = this.editing();
    const req = current ? this.api.updateTransaction(current.id, body) : this.api.createTransaction(body);
    this.saving.set(true);
    req.subscribe({
      next: () => {
        this.saving.set(false);
        this.close();
        this.load();
      },
      error: (e) => {
        this.saving.set(false);
        this.formError.set(errorMessage(e));
      },
    });
  }

  remove(t: NetworkTransaction): void {
    if (!confirm(`Delete transaction #${t.id}?`)) return;
    this.api.deleteTransaction(t.id).subscribe({
      next: () => this.load(),
      error: (e) => this.error.set(errorMessage(e)),
    });
  }
}
