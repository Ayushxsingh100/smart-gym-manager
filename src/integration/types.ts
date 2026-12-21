export type OperatingMode = 'standalone' | 'integrated';

export interface FinancialAuthorityAdapter {
  readonly mode: OperatingMode;
  allowsLocalAuthoritativePayments(): boolean;
}

export interface SmartDukaanConnectAdapter {
  verifyActiveMembership(gymId: string, externalMemberRef: string): Promise<never>;
  createMembershipCharge(input: Record<string, unknown>): Promise<never>;
  handleInboundEvent(
    eventType: 'membership.changed' | 'payment.confirmed' | 'sale.completed',
    payload: unknown
  ): Promise<never>;
}

export class IntegrationDisabledError extends Error {
  constructor(message = 'SmartDukaan integration is disabled in V1 (INTEGRATION_ENABLED=false)') {
    super(message);
    this.name = 'IntegrationDisabledError';
  }
}

export function isIntegrationEnabled(): boolean {
  return process.env.INTEGRATION_ENABLED === 'true';
}
