import { describe, expect, it } from 'vitest';
import { buildCsvDocument, escapeCsvCell, parseCsv } from '@/lib/csv';
import { buildCsvPreviewFromRows } from '@/modules/members/service';

describe('CSV safety and import preview (FR-11, FR-31, Q-02)', () => {
  it('neutralizes formula-injection prefixes on export', () => {
    expect(escapeCsvCell('=CMD|calc')).toBe("'=CMD|calc");
    expect(escapeCsvCell('+SUM(A1:A2)')).toBe("'+SUM(A1:A2)");
    expect(escapeCsvCell('-100')).toBe("'-100");
    expect(escapeCsvCell('@evil')).toBe("'@evil");
  });

  it('builds UTF-8 BOM Excel-compatible CSV document', () => {
    const csv = buildCsvDocument(['Name', 'Note'], [['Rahul', '=1+1']]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain("'=1+1");
  });

  it('parses quoted CSV fields cleanly', () => {
    const rows = parseCsv('name,note\n"Singh, Rahul","Paid ""cash"""\n');
    expect(rows).toEqual([
      ['name', 'note'],
      ['Singh, Rahul', 'Paid "cash"'],
    ]);
  });

  it('validates duplicates, phone normalization, plan match, and opening balances in dry-run preview', () => {
    const csv = [
      'name,phone,plan,start_date,opening_paid',
      'Rahul Sharma,9876543210,Monthly,2026-12-21,500',
      'Duplicate In File,9876543210,Monthly,2026-12-21,0',
      'Existing Member,9876543211,Monthly,2026-12-21,0',
      'Overpaid Member,9876543212,Monthly,2026-12-21,2000',
      'Bad Plan,9876543213,Gold,2026-12-21,0',
      'Zero Balance,9876543214,Trial,2026-12-21,0',
    ].join('\n');

    const preview = buildCsvPreviewFromRows({
      csvText: csv,
      plans: [
        { id: 'p1', name: 'Monthly', duration_days: 30, price_paise: '150000' },
        { id: 'p2', name: 'Trial', duration_days: 7, price_paise: '0' },
      ],
      existingPhonesE164: new Set(['+919876543211']),
    });

    expect(preview.totalRows).toBe(6);
    expect(preview.validRows).toBe(2);
    expect(preview.errorRows).toBe(4);
    expect(preview.totalOpeningBalancePaise).toBe('50000'); // ₹500 opening balance
    expect(preview.rows[0]!.endDate).toBe('2027-01-19');
    expect(preview.rows[1]!.errors[0]).toMatch(/Duplicate phone/i);
    expect(preview.rows[2]!.errors[0]).toMatch(/already exists/i);
    expect(preview.rows[3]!.errors[0]).toMatch(/exceeds plan price/i);
    expect(preview.rows[4]!.errors[0]).toMatch(/Unknown membership plan/i);
    expect(preview.rows[5]!.status).toBe('valid');
  });
});
