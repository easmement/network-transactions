import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { CLIENTS, TRANSACTIONS } from '../../testing/test-helpers';
import { NetworkTransaction, Page } from '../models';
import { TransactionsPage } from './transactions-page';

const PAGE: Page<NetworkTransaction> = { content: TRANSACTIONS, page: 0, size: 25, totalElements: 60, totalPages: 3 };

describe('TransactionsPage', () => {
  let fixture: ComponentFixture<TransactionsPage>;
  let page: TransactionsPage;
  let http: HttpTestingController;

  const el = () => fixture.nativeElement as HTMLElement;
  const listRequest = (): TestRequest => http.expectOne((r) => r.url === '/api/transactions' && r.method === 'GET');
  const buttonByText = (label: string) =>
    Array.from(el().querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.trim().startsWith(label))!;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [TransactionsPage],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(TransactionsPage);
    page = fixture.componentInstance;
    fixture.detectChanges(); // ngOnInit
  });

  afterEach(() => {
    http.verify();
    vi.restoreAllMocks();
  });

  async function loadInitial(clients = CLIENTS, first = PAGE) {
    http.expectOne('/api/clients').flush(clients);
    listRequest().flush(first);
    await fixture.whenStable();
  }

  it('shows nothing until the first page arrives, then the rows and pager', async () => {
    expect(page.page()).toBeNull();
    await loadInitial();

    const rows = el().querySelectorAll('tbody tr');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('ws-atlas-014.hq.orbitalforge.example');
    expect(rows[0].textContent).toContain('api.cloudnimbus.example:443');
    expect(rows[0].textContent).toContain('2.0 KB');
    expect(el().querySelector('.pager')?.textContent).toContain('60 transactions · page 1 of 3');
  });

  it('shows an empty state when nothing matches', async () => {
    await loadInitial(CLIENTS, { content: [], page: 0, size: 25, totalElements: 0, totalPages: 0 });
    expect(el().querySelector('tbody')?.textContent).toContain('No transactions match.');
    expect(el().querySelector('.pager')?.textContent).toContain('page 1 of 1');
  });

  it('searches with the selected filters from the first page', async () => {
    await loadInitial();
    page.query = { ...page.query, page: 2, clientId: 1, status: 'TIMEOUT', protocol: 'DNS', destination: 'resolvr' };
    page.search();

    const params = listRequest().request.params;
    expect(params.get('page')).toBe('0');
    expect(params.get('clientId')).toBe('1');
    expect(params.get('status')).toBe('TIMEOUT');
    expect(params.get('protocol')).toBe('DNS');
    expect(params.get('destination')).toBe('resolvr');
  });

  it('searches as the filter bar controls change', async () => {
    await loadInitial();
    await fixture.whenStable(); // let ngModel write the initial values
    const select = (label: string) => el().querySelector<HTMLSelectElement>(`.filters select[aria-label="${label}"]`)!;
    const choose = async (s: HTMLSelectElement, index: number) => {
      s.value = s.options[index].value;
      s.dispatchEvent(new Event('change'));
      await fixture.whenStable();
    };

    await choose(select('Client'), 1);
    expect(listRequest().request.params.get('clientId')).toBe('1');

    await choose(select('Protocol'), 3); // HTTP, HTTPS, DNS
    expect(listRequest().request.params.get('protocol')).toBe('DNS');

    await choose(select('Status'), 2); // SUCCESS, TIMEOUT
    expect(listRequest().request.params.get('status')).toBe('TIMEOUT');

    const input = el().querySelector<HTMLInputElement>('.filters input[type="search"]')!;
    input.value = 'vaultbox';
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter' }));
    expect(listRequest().request.params.get('destination')).toBe('vaultbox');

    input.value = '';
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('search')); // the search box's clear (x) button
    expect(listRequest().request.params.has('destination')).toBe(false);
  });

  it('changes the page size and jumps to the first and last pages', async () => {
    await loadInitial();
    await fixture.whenStable();
    const size = el().querySelector<HTMLSelectElement>('.pager select')!;
    size.value = size.options[2].value; // 50 / page
    size.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    const resized = listRequest();
    expect(resized.request.params.get('size')).toBe('50');
    resized.flush({ ...PAGE, page: 1 });
    await fixture.whenStable();

    buttonByText('»').click();
    const last = listRequest();
    expect(last.request.params.get('page')).toBe('2');
    last.flush({ ...PAGE, page: 2 });
    await fixture.whenStable();

    buttonByText('«').click();
    expect(listRequest().request.params.get('page')).toBe('0');
  });

  it('submits the form with the Save button', async () => {
    await loadInitial();
    page.openNew();
    page.form.patchValue({ destinationHost: 'git.codequarry.example', protocol: 'SSH', destinationPort: 22 });
    await fixture.whenStable();
    el().querySelector<HTMLFormElement>('form.modal')!.dispatchEvent(new Event('submit'));
    http.expectOne({ method: 'POST', url: '/api/transactions' }).flush(TRANSACTIONS[0]);
    listRequest().flush(PAGE);
  });

  it('pages forward and back with the pager buttons', async () => {
    await loadInitial();
    buttonByText('Next').click();
    const next = listRequest();
    expect(next.request.params.get('page')).toBe('1');
    next.flush({ ...PAGE, page: 1 });
    await fixture.whenStable();

    buttonByText('‹ Prev').click();
    expect(listRequest().request.params.get('page')).toBe('0');
  });

  it('toggles the sort direction on the current column and starts new columns descending', async () => {
    await loadInitial();
    expect(page.sortIndicator('timestamp')).toBe(' ▼');
    expect(page.sortIndicator('latencyMs')).toBe('');

    page.sortBy('timestamp');
    expect(listRequest().request.params.get('sort')).toBe('timestamp,asc');
    expect(page.sortIndicator('timestamp')).toBe(' ▲');

    page.sortBy('latencyMs');
    expect(listRequest().request.params.get('sort')).toBe('latencyMs,desc');
    expect(page.sortIndicator('timestamp')).toBe('');

    buttonByText('Latency').click();
    expect(listRequest().request.params.get('sort')).toBe('latencyMs,asc');
  });

  it('shows an error when loading fails and clears it on the next success', async () => {
    http.expectOne('/api/clients').flush(CLIENTS);
    listRequest().flush({ detail: 'Database locked' }, { status: 500, statusText: 'Server Error' });
    await fixture.whenStable();
    expect(el().querySelector('.alert')?.textContent).toContain('Database locked');

    page.load();
    listRequest().flush(PAGE);
    await fixture.whenStable();
    expect(page.error()).toBeNull();
  });

  it('opens the new-transaction form with defaults for the first client', async () => {
    await loadInitial();
    buttonByText('+ New transaction').click();
    await fixture.whenStable();

    expect(el().querySelector('.modal h2')?.textContent).toContain('New transaction');
    expect(page.form.getRawValue().clientId).toBe(1);
    expect(page.form.getRawValue().timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    expect(page.form.invalid).toBe(true); // destination host is required
  });

  it('defaults the client to none when the client list failed to load', async () => {
    // Known quirk: a later successful page load clears this error, so the page response comes first here.
    listRequest().flush(PAGE);
    http.expectOne('/api/clients').flush(null, { status: 0, statusText: 'Unknown Error' });
    await fixture.whenStable();
    expect(page.error()).toContain('Cannot reach the backend');

    page.openNew();
    expect(page.form.getRawValue().clientId).toBe(0);
  });

  it('does not submit an invalid form', async () => {
    await loadInitial();
    page.openNew();
    page.save();
    expect(page.saving()).toBe(false);
  });

  it('creates a transaction, closes the form and reloads', async () => {
    await loadInitial();
    page.openNew();
    page.form.patchValue({ destinationHost: 'ns2.resolvr.example', protocol: 'DNS', destinationPort: 53 });
    page.save();
    expect(page.saving()).toBe(true);

    const post = http.expectOne({ method: 'POST', url: '/api/transactions' });
    expect(post.request.body).toMatchObject({ clientId: 1, destinationHost: 'ns2.resolvr.example', protocol: 'DNS' });
    post.flush({ ...TRANSACTIONS[0], id: 99 });
    listRequest().flush(PAGE);
    await fixture.whenStable();

    expect(page.saving()).toBe(false);
    expect(page.editing()).toBeUndefined();
    expect(el().querySelector('.modal')).toBeNull();
  });

  it('fills in the current time when the timestamp is cleared', async () => {
    await loadInitial();
    page.openNew();
    page.form.patchValue({ destinationHost: 'x.example', timestamp: '' });
    page.save();
    const post = http.expectOne({ method: 'POST', url: '/api/transactions' });
    expect(post.request.body.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    post.flush(TRANSACTIONS[0]);
    listRequest().flush(PAGE);
  });

  it('edits an existing transaction', async () => {
    await loadInitial();
    el().querySelectorAll<HTMLButtonElement>('td.actions button')[2].click(); // Edit on row 2 (no destination IP)
    await fixture.whenStable();

    expect(el().querySelector('.modal h2')?.textContent).toContain('Edit transaction #11');
    expect(page.form.getRawValue().destinationIp).toBe('');
    expect(page.form.getRawValue().timestamp).toBe('2026-11-29T09:20');

    page.form.patchValue({ status: 'SUCCESS' });
    page.save();
    const put = http.expectOne({ method: 'PUT', url: '/api/transactions/11' });
    expect(put.request.body.status).toBe('SUCCESS');
    put.flush(TRANSACTIONS[1]);
    listRequest().flush(PAGE);
    await fixture.whenStable();
    expect(page.editing()).toBeUndefined();
  });

  it('keeps the form open and shows the error when saving fails', async () => {
    await loadInitial();
    page.edit(TRANSACTIONS[0]);
    expect(page.form.getRawValue().destinationIp).toBe('203.0.113.10');
    page.save();
    http
      .expectOne({ method: 'PUT', url: '/api/transactions/10' })
      .flush({ detail: 'DNS client 1 not found' }, { status: 404, statusText: 'Not Found' });
    await fixture.whenStable();

    expect(page.saving()).toBe(false);
    expect(el().querySelector('.modal .alert')?.textContent).toContain('DNS client 1 not found');
  });

  it('closes the form with Cancel and by clicking the backdrop', async () => {
    await loadInitial();
    page.openNew();
    await fixture.whenStable();
    buttonByText('Cancel').click();
    await fixture.whenStable();
    expect(el().querySelector('.modal')).toBeNull();

    page.openNew();
    await fixture.whenStable();
    el().querySelector<HTMLElement>('.modal')!.click(); // clicks inside the form don't close it
    expect(page.editing()).toBeNull();
    el().querySelector<HTMLElement>('.modal-backdrop')!.click();
    expect(page.editing()).toBeUndefined();
  });

  it('deletes a transaction only after confirmation', async () => {
    await loadInitial();
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    page.remove(TRANSACTIONS[0]);
    expect(confirmSpy).toHaveBeenCalledWith('Delete transaction #10?');

    confirmSpy.mockReturnValue(true);
    el().querySelectorAll<HTMLButtonElement>('td.actions button.danger')[0].click();
    http.expectOne({ method: 'DELETE', url: '/api/transactions/10' }).flush(null);
    listRequest().flush(PAGE);
  });

  it('shows an error when a delete fails', async () => {
    await loadInitial();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    page.remove(TRANSACTIONS[1]);
    http
      .expectOne({ method: 'DELETE', url: '/api/transactions/11' })
      .flush({ detail: 'Transaction 11 not found' }, { status: 404, statusText: 'Not Found' });
    expect(page.error()).toBe('Transaction 11 not found');
  });
});
