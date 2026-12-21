import { IntegrationDisabledError, type SmartDukaanConnectAdapter } from './types';

/**
 * V1 Stub only. Live SmartDukaan integration is disabled in V1 and requires
 * read-only source inspection, contract testing, identifier mapping, and
 * reconciliation approval before implementation.
 */
export class DisabledSmartDukaanConnectAdapter implements SmartDukaanConnectAdapter {
  async verifyActiveMembership(): Promise<never> {
    throw new IntegrationDisabledError();
  }

  async createMembershipCharge(): Promise<never> {
    throw new IntegrationDisabledError();
  }

  async handleInboundEvent(): Promise<never> {
    throw new IntegrationDisabledError();
  }
}

export const smartDukaanConnectAdapter = new DisabledSmartDukaanConnectAdapter();
