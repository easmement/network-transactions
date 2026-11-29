import { DatePipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';

import { ApiService, errorMessage } from '../api.service';
import { DnsClient, DnsClientRequest } from '../models';

const HOSTNAME = /^(?=.{1,253}$)[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;

@Component({
  selector: 'app-clients-page',
  imports: [ReactiveFormsModule, DatePipe],
  template: `
    <div class="page-head">
      <h1>DNS Clients</h1>
      <div class="filters">
        <input type="search" placeholder="Filter hostname, dept, location…" [value]="filter()"
               (input)="filter.set($any($event.target).value)" aria-label="Filter clients" />
        <button type="button" class="primary" (click)="openNew()">+ New client</button>
      </div>
    </div>

    @if (error()) {
      <div class="alert" role="alert">{{ error() }}</div>
    }

    <section class="card">
      <div class="table-wrap">
        <table>
          <thead>
            <tr><th>ID</th><th>Hostname</th><th>IP address</th><th>Department</th><th>Location</th><th>Active</th><th>Created</th><th></th></tr>
          </thead>
          <tbody>
            @for (c of filtered(); track c.id) {
              <tr>
                <td class="num">{{ c.id }}</td>
                <td class="mono">{{ c.hostname }}</td>
                <td class="mono">{{ c.ipAddress }}</td>
                <td>{{ c.department }}</td>
                <td>{{ c.location }}</td>
                <td>{{ c.active ? 'Yes' : 'No' }}</td>
                <td>{{ c.createdAt | date: 'mediumDate' }}</td>
                <td class="actions">
                  <button type="button" (click)="edit(c)">Edit</button>
                  <button type="button" class="danger" (click)="remove(c)">Delete</button>
                </td>
              </tr>
            } @empty {
              <tr><td colspan="8" class="muted center">No clients found.</td></tr>
            }
          </tbody>
        </table>
      </div>
    </section>

    @if (editing() !== undefined) {
      <div class="modal-backdrop" (click)="close()">
        <form class="modal" [formGroup]="form" (ngSubmit)="save()" (click)="$event.stopPropagation()">
          <h2>{{ editing() ? 'Edit client #' + editing()!.id : 'New DNS client' }}</h2>
          <label>Hostname (FQDN)
            <input formControlName="hostname" placeholder="ws-example-001.hq.orbitalforge.example" />
            @if (form.controls.hostname.touched && form.controls.hostname.invalid) {
              <small class="field-error">A valid DNS hostname is required.</small>
            }
          </label>
          <label>IP address <input formControlName="ipAddress" placeholder="10.20.1.99" /></label>
          <div class="row">
            <label>Department <input formControlName="department" /></label>
            <label>Location <input formControlName="location" /></label>
          </div>
          <label class="check"><input type="checkbox" formControlName="active" /> Active</label>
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
export class ClientsPage implements OnInit {
  private readonly api = inject(ApiService);
  private readonly fb = inject(FormBuilder).nonNullable;

  readonly clients = signal<DnsClient[]>([]);
  readonly filter = signal('');
  readonly error = signal<string | null>(null);
  readonly formError = signal<string | null>(null);
  readonly saving = signal(false);
  /** undefined = closed, null = creating, DnsClient = editing */
  readonly editing = signal<DnsClient | null | undefined>(undefined);

  readonly filtered = computed(() => {
    const f = this.filter().toLowerCase().trim();
    if (!f) return this.clients();
    return this.clients().filter((c) =>
      [c.hostname, c.ipAddress, c.department, c.location].some((v) => v?.toLowerCase().includes(f)),
    );
  });

  readonly form = this.fb.group({
    hostname: ['', [Validators.required, Validators.pattern(HOSTNAME)]],
    ipAddress: ['', [Validators.required, Validators.maxLength(45)]],
    department: [''],
    location: [''],
    active: [true],
  });

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.api.listClients().subscribe({
      next: (c) => this.clients.set(c),
      error: (e) => this.error.set(errorMessage(e)),
    });
  }

  openNew(): void {
    this.form.reset({ hostname: '', ipAddress: '', department: '', location: '', active: true });
    this.formError.set(null);
    this.editing.set(null);
  }

  edit(c: DnsClient): void {
    this.form.reset({
      hostname: c.hostname,
      ipAddress: c.ipAddress,
      department: c.department ?? '',
      location: c.location ?? '',
      active: c.active,
    });
    this.formError.set(null);
    this.editing.set(c);
  }

  close(): void {
    this.editing.set(undefined);
  }

  save(): void {
    if (this.form.invalid) return;
    const body: DnsClientRequest = this.form.getRawValue();
    const current = this.editing();
    const req = current ? this.api.updateClient(current.id, body) : this.api.createClient(body);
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

  remove(c: DnsClient): void {
    if (!confirm(`Delete ${c.hostname} and all of its transactions?`)) return;
    this.api.deleteClient(c.id).subscribe({
      next: () => this.load(),
      error: (e) => this.error.set(errorMessage(e)),
    });
  }
}
