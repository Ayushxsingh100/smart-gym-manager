import type { FinancialAuthorityAdapter } from './types';

export class StandaloneFinancialAdapter implements FinancialAuthorityAdapter {
  readonly mode = 'standalone' as const;

  allowsLocalAuthoritativePayments(): boolean {
    return true;
  }
}

export const standaloneFinancialAdapter = new StandaloneFinancialAdapter();
