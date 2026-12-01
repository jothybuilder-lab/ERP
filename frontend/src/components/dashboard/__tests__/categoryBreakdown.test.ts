import { describe, expect, it } from 'vitest';
import { buildCategorySlices } from '../CategoryBreakdownChart';

describe('buildCategorySlices', () => {
  it('keeps small non-zero Miscellaneous / Others shares visible in nonZero and labels <0.1% cleanly', () => {
    const result = buildCategorySlices({
      materials: 36000000,
      labour: 4736000,
      expenses: 17053300,
      miscellaneous: 10700,
      total: 57800000,
    });

    expect(result.nonZero.map((s) => s.key)).toEqual(['materials', 'labour', 'expenses', 'miscellaneous']);
    const misc = result.slices.find((s) => s.key === 'miscellaneous');
    expect(misc?.amount).toBe(10700);
    expect(misc?.pctLabel).toBe('<0.1%');

    const zeroBreakdown = buildCategorySlices({
      materials: 1000,
      labour: 0,
      expenses: 0,
      miscellaneous: 0,
      total: 1000,
    });
    expect(zeroBreakdown.slices.find((s) => s.key === 'labour')?.pctLabel).toBe('0%');
    expect(zeroBreakdown.nonZero).toHaveLength(1);
  });
});
