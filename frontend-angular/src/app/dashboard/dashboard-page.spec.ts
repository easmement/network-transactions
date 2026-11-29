import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { CLIENTS, SERIES, TRANSACTIONS, fakeChartFactory, stubMatchMedia } from '../../testing/test-helpers';
import { DashboardSummary } from '../models';
import { DashboardPage } from './dashboard-page';
import { CHART_FACTORY } from './requests-chart';

const SUMMARY: DashboardSummary = {
  clientCount: 20,
  transactionCount: 6350,
  failureCount: 600,
  totalBytes: 14_148_945_790,
  averageLatencyMs: 819.3,
};

describe('DashboardPage', () => {
  let fixture: ComponentFixture<DashboardPage>;
  let page: DashboardPage;
  let http: HttpTestingController;
  let fake: ReturnType<typeof fakeChartFactory>;

  const el = () => fixture.nativeElement as HTMLElement;
  const text = () => el().textContent ?? '';
  const seriesRequest = () => http.expectOne((r) => r.url === '/api/stats/requests-per-hour');

  beforeEach(() => {
    stubMatchMedia();
    fake = fakeChartFactory();
    TestBed.configureTestingModule({
      imports: [DashboardPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: CHART_FACTORY, useValue: fake.factory },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(DashboardPage);
    page = fixture.componentInstance;
    fixture.detectChanges(); // ngOnInit
  });

  afterEach(() => http.verify());

  async function loadAll(series = SERIES) {
    http.expectOne('/api/stats/summary').flush(SUMMARY);
    http.expectOne('/api/clients').flush(CLIENTS);
    http
      .expectOne((r) => r.url === '/api/transactions')
      .flush({ content: TRANSACTIONS, page: 0, size: 10, totalElements: 2, totalPages: 1 });
    seriesRequest().flush(series);
    await fixture.whenStable();
  }

  it('starts with no summary, no peak and a 0% failure rate', async () => {
    expect(page.summary()).toBeNull();
    expect(page.peak()).toBeNull();
    expect(page.failureRate()).toBe(0);
    expect(page.totalInRange()).toBe(0);
    await loadAll();
  });

  it('shows summary tiles, the chart and the latest transactions', async () => {
    await loadAll();

    expect(text()).toContain('6,350');
    expect(text()).toContain('9.4%'); // 600 / 6350
    expect(text()).toContain('13.2 GB');
    expect(text()).toContain('819.3 ms');
    expect(text()).toContain('250 requests in the last 48 h');
    expect(text()).toContain('peak 120');
    expect(el().querySelector('app-requests-chart')).not.toBeNull();
    expect(fake.charts).toHaveLength(1);
    expect(text()).toContain('api.cloudnimbus.example:443');
    expect(el().querySelectorAll('.badge')).toHaveLength(2);
  });

  it('keeps the earliest hour as the peak when counts tie', async () => {
    await loadAll([
      { hour: '2026-11-29T07:00:00', count: 50 },
      { hour: '2026-11-29T08:00:00', count: 50 },
    ]);
    expect(page.peak()?.hour).toBe('2026-11-29T07:00:00');
  });

  it('reports a 0% failure rate when there are no transactions', async () => {
    await loadAll();
    page.summary.set({ ...SUMMARY, transactionCount: 0, failureCount: 0 });
    expect(page.failureRate()).toBe(0);
  });

  it('reloads the series for another time range', async () => {
    await loadAll();
    const button = Array.from(el().querySelectorAll<HTMLButtonElement>('.segmented button')).find(
      (b) => b.textContent?.trim() === '24h',
    )!;
    button.click();

    const req = seriesRequest();
    expect(req.request.params.get('hours')).toBe('24');
    req.flush(SERIES.slice(0, 1));
    await fixture.whenStable();
    expect(page.hours()).toBe(24);
    expect(button.classList).toContain('on');
  });

  it('reloads the series for one client', async () => {
    await loadAll();
    await fixture.whenStable(); // let ngModel write the initial value
    const select = el().querySelector<HTMLSelectElement>('select[aria-label="Filter by client"]')!;
    select.value = select.options[1].value;
    select.dispatchEvent(new Event('change'));
    const req = seriesRequest();
    expect(req.request.params.get('clientId')).toBe('1');
    req.flush(SERIES);
    await fixture.whenStable();
    expect(page.clientId()).toBe(1);
    expect(el().querySelectorAll('select option')).toHaveLength(CLIENTS.length + 1);
  });

  it('switches between chart and table views', async () => {
    await loadAll();
    const toggle = el().querySelector<HTMLButtonElement>('button.link')!;
    expect(toggle.textContent).toContain('Show table');

    toggle.click();
    await fixture.whenStable();
    expect(el().querySelector('app-requests-chart')).toBeNull();
    expect(el().querySelectorAll('.table-wrap.short tbody tr')).toHaveLength(SERIES.length);
    expect(toggle.textContent).toContain('Show chart');

    toggle.click();
    await fixture.whenStable();
    expect(el().querySelector('app-requests-chart')).not.toBeNull();
  });

  it('shows an error when the initial load fails', async () => {
    http.expectOne('/api/stats/summary').flush(null, { status: 0, statusText: 'Unknown Error' });
    // forkJoin has already failed, so the other two responses no longer matter
    http.match((r) => r.url === '/api/clients' || r.url === '/api/transactions');
    seriesRequest().flush(SERIES);
    await fixture.whenStable();
    expect(el().querySelector('.alert')?.textContent).toContain('Cannot reach the backend');
  });

  it('shows an error when the series fails to load', async () => {
    http.expectOne('/api/stats/summary').flush(SUMMARY);
    http.expectOne('/api/clients').flush(CLIENTS);
    http
      .expectOne((r) => r.url === '/api/transactions')
      .flush({ content: [], page: 0, size: 10, totalElements: 0, totalPages: 0 });
    seriesRequest().flush({ detail: 'Stats unavailable' }, { status: 503, statusText: 'Service Unavailable' });
    await fixture.whenStable();
    expect(page.error()).toBe('Stats unavailable');
  });
});
