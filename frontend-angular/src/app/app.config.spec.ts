import { appConfig } from './app.config';
import { routes } from './app.routes';
import { ClientsPage } from './clients/clients-page';
import { DashboardPage } from './dashboard/dashboard-page';
import { PROTOCOLS, STATUSES } from './models';
import { TransactionsPage } from './transactions/transactions-page';

describe('app configuration', () => {
  it('registers the application providers', () => {
    expect(appConfig.providers.length).toBeGreaterThanOrEqual(3);
  });

  it('routes each page and redirects unknown URLs to the dashboard', () => {
    expect(routes.find((r) => r.path === '')?.component).toBe(DashboardPage);
    expect(routes.find((r) => r.path === 'transactions')?.component).toBe(TransactionsPage);
    expect(routes.find((r) => r.path === 'clients')?.component).toBe(ClientsPage);
    expect(routes.find((r) => r.path === '**')?.redirectTo).toBe('');
  });

  it('lists the protocol and status values the API accepts', () => {
    expect(PROTOCOLS).toContain('HTTPS');
    expect(STATUSES).toEqual(['SUCCESS', 'TIMEOUT', 'REFUSED', 'RESET', 'ERROR']);
  });
});
