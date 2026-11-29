export const PROTOCOLS = ['HTTP', 'HTTPS', 'DNS', 'SSH', 'SMTP', 'NTP', 'LDAP'] as const;
export const STATUSES = ['SUCCESS', 'TIMEOUT', 'REFUSED', 'RESET', 'ERROR'] as const;

export type Protocol = (typeof PROTOCOLS)[number];
export type TransactionStatus = (typeof STATUSES)[number];

export interface DnsClient {
  id: number;
  hostname: string;
  ipAddress: string;
  department: string | null;
  location: string | null;
  active: boolean;
  createdAt: string;
}

export type DnsClientRequest = Omit<DnsClient, 'id' | 'createdAt'>;

export interface NetworkTransaction {
  id: number;
  clientId: number;
  clientHostname: string;
  timestamp: string;
  protocol: Protocol;
  destinationHost: string;
  destinationIp: string | null;
  destinationPort: number;
  bytesSent: number;
  bytesReceived: number;
  latencyMs: number;
  status: TransactionStatus;
}

export type TransactionRequest = Omit<NetworkTransaction, 'id' | 'clientHostname'>;

export interface Page<T> {
  content: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

export interface HourlyCount {
  hour: string;
  count: number;
}

export interface DashboardSummary {
  clientCount: number;
  transactionCount: number;
  failureCount: number;
  totalBytes: number;
  averageLatencyMs: number;
}

export interface TransactionQuery {
  page: number;
  size: number;
  sort: string;
  clientId?: number | null;
  status?: TransactionStatus | '';
  protocol?: Protocol | '';
  destination?: string;
}
