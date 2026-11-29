import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { CLIENTS } from '../../testing/test-helpers';
import { ClientsPage } from './clients-page';

describe('ClientsPage', () => {
  let fixture: ComponentFixture<ClientsPage>;
  let page: ClientsPage;
  let http: HttpTestingController;

  const el = () => fixture.nativeElement as HTMLElement;
  const listRequest = () => http.expectOne({ method: 'GET', url: '/api/clients' });
  const buttonByText = (label: string) =>
    Array.from(el().querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.trim() === label)!;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ClientsPage],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ClientsPage);
    page = fixture.componentInstance;
    fixture.detectChanges(); // ngOnInit
  });

  afterEach(() => {
    http.verify();
    vi.restoreAllMocks();
  });

  async function loadInitial(clients = CLIENTS) {
    listRequest().flush(clients);
    await fixture.whenStable();
  }

  async function typeFilter(value: string) {
    const input = el().querySelector<HTMLInputElement>('input[type="search"]')!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  it('lists every client', async () => {
    await loadInitial();
    const rows = el().querySelectorAll('tbody tr');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('ws-atlas-014.hq.orbitalforge.example');
    expect(rows[0].textContent).toContain('Yes');
    expect(rows[1].textContent).toContain('No'); // inactive kiosk
  });

  it('filters by hostname, IP, department or location, ignoring case and blanks', async () => {
    await loadInitial();
    await typeFilter('  ENGINEERING ');
    expect(page.filtered().map((c) => c.id)).toEqual([1]);

    await typeFilter('10.30.');
    expect(page.filtered().map((c) => c.id)).toEqual([2]);

    await typeFilter('nothing-matches');
    expect(el().querySelector('tbody')?.textContent).toContain('No clients found.');

    await typeFilter('   ');
    expect(page.filtered()).toHaveLength(2);
  });

  it('shows an error when the list fails to load', async () => {
    listRequest().flush({ detail: 'Server down' }, { status: 500, statusText: 'Server Error' });
    await fixture.whenStable();
    expect(el().querySelector('.alert')?.textContent).toContain('Server down');
  });

  it('opens an empty form for a new client', async () => {
    await loadInitial();
    buttonByText('+ New client').click();
    await fixture.whenStable();
    expect(el().querySelector('.modal h2')?.textContent).toContain('New DNS client');
    expect(page.form.getRawValue()).toEqual({ hostname: '', ipAddress: '', department: '', location: '', active: true });
  });

  it('flags an invalid hostname once touched and does not submit', async () => {
    await loadInitial();
    page.openNew();
    page.form.patchValue({ hostname: 'not a hostname!', ipAddress: '10.0.0.1' });
    page.form.controls.hostname.markAsTouched();
    await fixture.whenStable();
    expect(el().querySelector('.field-error')?.textContent).toContain('valid DNS hostname');

    page.save();
    expect(page.saving()).toBe(false);
  });

  it('creates a client, closes the form and reloads', async () => {
    await loadInitial();
    page.openNew();
    page.form.patchValue({ hostname: 'ws-new-001.lab.orbitalforge.example', ipAddress: '10.99.0.1' });
    page.save();
    expect(page.saving()).toBe(true);

    const post = http.expectOne({ method: 'POST', url: '/api/clients' });
    expect(post.request.body.hostname).toBe('ws-new-001.lab.orbitalforge.example');
    post.flush({ ...CLIENTS[0], id: 3 });
    listRequest().flush(CLIENTS);
    await fixture.whenStable();

    expect(page.saving()).toBe(false);
    expect(page.editing()).toBeUndefined();
  });

  it('submits the form with the Save button', async () => {
    await loadInitial();
    page.openNew();
    page.form.patchValue({ hostname: 'ws-new-002.lab.orbitalforge.example', ipAddress: '10.99.0.2' });
    await fixture.whenStable();
    el().querySelector<HTMLFormElement>('form.modal')!.dispatchEvent(new Event('submit'));
    http.expectOne({ method: 'POST', url: '/api/clients' }).flush(CLIENTS[0]);
    listRequest().flush(CLIENTS);
  });

  it('edits a client, turning missing department and location into empty fields', async () => {
    await loadInitial();
    el().querySelectorAll<HTMLButtonElement>('td.actions button')[2].click(); // Edit on the kiosk row
    await fixture.whenStable();

    expect(el().querySelector('.modal h2')?.textContent).toContain('Edit client #2');
    expect(page.form.getRawValue()).toMatchObject({ department: '', location: '', active: false });

    page.form.patchValue({ department: 'Facilities' });
    page.save();
    const put = http.expectOne({ method: 'PUT', url: '/api/clients/2' });
    expect(put.request.body.department).toBe('Facilities');
    put.flush(CLIENTS[1]);
    listRequest().flush(CLIENTS);
  });

  it('keeps the form open and shows a conflict when saving fails', async () => {
    await loadInitial();
    page.edit(CLIENTS[0]);
    expect(page.form.getRawValue().department).toBe('Engineering');
    page.save();
    http
      .expectOne({ method: 'PUT', url: '/api/clients/1' })
      .flush({ detail: 'Hostname already exists: x' }, { status: 409, statusText: 'Conflict' });
    await fixture.whenStable();

    expect(page.saving()).toBe(false);
    expect(el().querySelector('.modal .alert')?.textContent).toContain('Hostname already exists');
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

  it('deletes a client only after confirmation', async () => {
    await loadInitial();
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    page.remove(CLIENTS[0]);
    expect(confirmSpy).toHaveBeenCalledWith(
      'Delete ws-atlas-014.hq.orbitalforge.example and all of its transactions?',
    );

    confirmSpy.mockReturnValue(true);
    el().querySelectorAll<HTMLButtonElement>('td.actions button.danger')[0].click();
    http.expectOne({ method: 'DELETE', url: '/api/clients/1' }).flush(null);
    listRequest().flush(CLIENTS.slice(1));
  });

  it('shows an error when a delete fails', async () => {
    await loadInitial();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    page.remove(CLIENTS[1]);
    http
      .expectOne({ method: 'DELETE', url: '/api/clients/2' })
      .flush({ detail: 'DNS client 2 not found' }, { status: 404, statusText: 'Not Found' });
    expect(page.error()).toBe('DNS client 2 not found');
  });
});
