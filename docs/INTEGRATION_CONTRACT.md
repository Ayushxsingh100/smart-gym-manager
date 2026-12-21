# Integration Contract — SmartDukaan Connect (Future Optional)

> [!IMPORTANT]
> **Verification Status:** The SmartDukaan repository is **not** available in `e:\Gym Owner Project`. All SmartDukaan capabilities listed below are **reported by the product owner** and have **NOT** been independently source-verified by this engineering agent. Do **NOT** treat them as verified contracts.

---

## 1. V1 Integration Status

- **Live integration required in V1:** **NO**
- **Integrated mode in V1:** **DISABLED** (`INTEGRATION_ENABLED=false` + DB check constraint `chk_v1_standalone_only`)
- **SmartDukaan repository modifications:** **STRICTLY PROHIBITED**
- **V1 responsibility:** Define a clean, minimal TypeScript port/adapter boundary so standalone Gym Manager operates independently while remaining ready for future integration.

---

## 2. SmartDukaan Capabilities: Verified vs. Unverified

### Independently Source-Verified by Coding Agent
- **None.** No SmartDukaan source code, OpenAPI spec, SDK package, or sandbox environment has been provided in this workspace.

### Product-Owner Reported (NOT Independently Source-Verified)

#### Reported Phase 6 Gym Capabilities
- Gym setup and member registration
- Membership plans and pricing
- Automatic membership expiry
- Membership renewal
- Membership history
- Billing and payment records
- Renewal reminder tasks
- Membership reports
- Attendance tracking
- Membership pause and cancellation
- Trainer appointments

*(Note: WhatsApp follow-up workflows were explicitly reported as **not verified as implemented** in SmartDukaan.)*

#### Reported SmartDukaan Connect APIs & Events

| Type | Identifier | Reported Purpose | Verification Status |
|---|---|---|---|
| HTTP Endpoint | `GET /api/v1/memberships` | Verify active membership | Reported — Unverified |
| HTTP Endpoint | `POST /api/v1/membership-charges` | Create a membership charge | Reported — Unverified |
| Event | `membership.changed` | Notify applications of membership changes | Reported — Unverified |
| Event | `payment.confirmed` | Notify applications of confirmed payments | Reported — Unverified |
| Event | `sale.completed` | Notify applications of completed sales | Reported — Unverified |

#### Reported Platform Capabilities
- Application Hub
- SDK
- Permissions
- Merchant consent
- Integration gateway

### Explicitly Unknown (Must NOT Be Invented)
- Request query/body parameters for `GET /api/v1/memberships` and `POST /api/v1/membership-charges`
- Response status codes and JSON payloads
- Authentication scheme (OAuth2, API key, HMAC, JWT, etc.)
- Webhook signature verification mechanism and retry semantics
- Event payload schemas and idempotency keys
- Rate limits, pagination, and error envelopes
- Whether full two-way member/plan/history synchronization APIs exist

---

## 3. Architectural Adapter Boundary (V1 Stub Interface)

Smart Gym Manager isolates all potential external financial/membership interactions behind an internal TypeScript port.

```typescript
// Conceptual Phase 1 interface (no live HTTP implementation in V1)
export type OperatingMode = 'standalone' | 'integrated';

export interface FinancialAuthorityAdapter {
  readonly mode: OperatingMode;
  /** Returns true if Gym Manager is allowed to record authoritative local payments. */
  allowsLocalAuthoritativePayments(): boolean;
}

export interface SmartDukaanConnectAdapter {
  /** Future: verify active membership via GET /api/v1/memberships */
  verifyActiveMembership(gymId: string, externalMemberRef: string): Promise<never>;
  /** Future: create charge via POST /api/v1/membership-charges */
  createMembershipCharge(input: Record<string, unknown>): Promise<never>;
  /** Future: handle verified inbound events */
  handleInboundEvent(eventType: 'membership.changed' | 'payment.confirmed' | 'sale.completed', payload: unknown): Promise<never>;
}
```

In V1:
- `StandaloneFinancialAdapter` is always wired (`allowsLocalAuthoritativePayments() === true`).
- `SmartDukaanConnectAdapter` throws `IntegrationDisabledError` if ever invoked while `INTEGRATION_ENABLED=false`.

---

## 4. Data Ownership Matrix

| Domain Data | Standalone Mode (V1 Active) | Integrated Mode (Future — Disabled in V1) |
|---|---|---|
| Gym profile & settings | Smart Gym Manager | TBD after contract review (likely mapped) |
| Members & contact details | Smart Gym Manager | Authoritative owner TBD (mapped via `integration_entity_mappings`) |
| Membership plans | Smart Gym Manager | Authoritative owner TBD |
| Membership validity & renewals | Smart Gym Manager | Agreed authoritative owner required before activation |
| **Confirmed financial records / payment ledger** | **Smart Gym Manager** (`authority_source = 'gym_manager'`) | **SmartDukaan** (`authority_source = 'smartdukaan'`) — **no duplicate ledger** |
| **Financial reports** | Smart Gym Manager standalone summaries | SmartDukaan authoritative financial reporting |
| Reminder drafts, WhatsApp deep links, call tasks | Smart Gym Manager | Smart Gym Manager |
| Follow-up outcomes | Smart Gym Manager | Smart Gym Manager |

---

## 5. Pre-Activation Gate for Future Integrated Mode (Change C)

Integrated mode **must remain disabled** until ALL of the following are completed and approved:
1. Read-only inspection of the actual SmartDukaan repository and Connect documentation.
2. Verified OpenAPI/event contracts and authentication/signature schemes.
3. Contract tests passing against a non-production SmartDukaan sandbox.
4. Explicit identifier mapping for gyms, members, plans, memberships, and payment records (`integration_entity_mappings`).
5. Tested migration and dry-run reconciliation script resolving duplicates and conflicts.
6. Verification that financial totals match and no second authoritative payment ledger is created.
7. Explicit sign-off from both the independent reviewer and product owner.
