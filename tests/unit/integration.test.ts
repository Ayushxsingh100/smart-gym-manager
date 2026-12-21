import { describe, expect, it } from 'vitest';
import { standaloneFinancialAdapter } from '@/integration/standalone';
import { smartDukaanConnectAdapter } from '@/integration/smartdukaan';
import { IntegrationDisabledError } from '@/integration/types';

describe('integration adapter boundary (V1 standalone)', () => {
  it('allows local authoritative payments in standalone mode', () => {
    expect(standaloneFinancialAdapter.mode).toBe('standalone');
    expect(standaloneFinancialAdapter.allowsLocalAuthoritativePayments()).toBe(true);
  });

  it('throws IntegrationDisabledError for SmartDukaan stub in V1', async () => {
    await expect(smartDukaanConnectAdapter.verifyActiveMembership()).rejects.toBeInstanceOf(
      IntegrationDisabledError
    );
    await expect(smartDukaanConnectAdapter.createMembershipCharge()).rejects.toBeInstanceOf(
      IntegrationDisabledError
    );
    await expect(smartDukaanConnectAdapter.handleInboundEvent()).rejects.toBeInstanceOf(
      IntegrationDisabledError
    );
  });
});
