/**
 * The tenant facts the bot is allowed to state. A missing answer must produce a
 * handoff, never a guess — this port is the only source the bot speaks from.
 */
export interface TenantLeaseSummary {
  code: string;
  unitCode: string;
  status: string;
  startDate: string;
  endDate: string;
  annualRent: string;
  currency: string;
}

export interface TenantBalanceSummary {
  outstandingAmount: string;
  currency: string;
  installmentsDue: number;
  nextDueDate?: string | null;
}

export interface TenantUnitSummary {
  code: string;
  name: string;
  projectName: string;
  unitType: string;
  bedrooms?: number | null;
  area?: number | null;
  occupancyStatus: string;
  askingRent?: string | null;
  currency: string;
}

export interface TenantViewingSummary {
  when: string;
  propertyName: string;
  unitCode: string;
}

export interface TenantDataPort {
  getLeaseStatus(companyId: string, phone: string): Promise<TenantLeaseSummary | null>;
  getOutstandingBalance(companyId: string, phone: string): Promise<TenantBalanceSummary | null>;
  findUnit(companyId: string, query: string): Promise<TenantUnitSummary | null>;
  getUpcomingViewing(companyId: string, phone: string): Promise<TenantViewingSummary | null>;
}

export const TENANT_DATA_PORT = Symbol("TENANT_DATA_PORT");
