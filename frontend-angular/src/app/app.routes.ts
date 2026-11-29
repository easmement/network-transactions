import { Routes } from '@angular/router';

import { ClientsPage } from './clients/clients-page';
import { DashboardPage } from './dashboard/dashboard-page';
import { TransactionsPage } from './transactions/transactions-page';

export const routes: Routes = [
  { path: '', component: DashboardPage, title: 'Dashboard · Network Transactions' },
  { path: 'transactions', component: TransactionsPage, title: 'Transactions · Network Transactions' },
  { path: 'clients', component: ClientsPage, title: 'DNS Clients · Network Transactions' },
  { path: '**', redirectTo: '' },
];
