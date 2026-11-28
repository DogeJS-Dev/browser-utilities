import { describe, expect, it } from 'vitest';
import { calculateFee, dogeToKoinu, koinuToDoge, policyTable, sizePresets } from '../src/lib/units.js';
import { MAX_MONEY, RECOMMENDED_FEE_RATE, feeForSize, estimateSize } from '@dogejs/core';

describe('dogeToKoinu', () => {
  const k = (s: string) => {
    const r = dogeToKoinu(s);
    if (!r.ok) throw new Error(r.error);
    return r;
  };
  it('exact conversions without floats', () => {
    expect(k('1').koinu).toBe(100000000n);
    expect(k('0.00000001').koinu).toBe(1n);
    expect(k('12.5').koinu).toBe(1250000000n);
    expect(k('0').koinu).toBe(0n);
    expect(k('0.1').koinu).toBe(10000000n);
    expect(k('000012.50000000').koinu).toBe(1250000000n);
    expect(k(' 7 ').koinu).toBe(700000000n);
  });
  it('values beyond 2^53 stay exact', () => {
    expect(k('90071992.54740993').koinu).toBe(9007199254740993n);
    expect(k('92233720368.54775807').koinu).toBe(9223372036854775807n);
    expect(k('92233720368.54775807').warning).toMatch(/sanity limit/);
  });
  it('max money is allowed, more gets a warning not an error', () => {
    expect(k('10000000000').koinu).toBe(MAX_MONEY);
    expect(k('10000000000').warning).toBeUndefined();
    expect(k('10000000000.00000001').warning).toMatch(/sanity limit/);
    expect(k('99999999999999999999999').koinu).toBe(99999999999999999999999n * 100000000n);
  });
  it('rejects: empty, 9 decimals, negative, commas, exponent, plus, leading/trailing dot, text, spaces', () => {
    const e = (s: string) => {
      const r = dogeToKoinu(s);
      if (r.ok) throw new Error(`accepted ${s}`);
      return r.error;
    };
    expect(e('')).toMatch(/Enter a number/);
    expect(e('0.000000001')).toMatch(/8 decimal places/);
    expect(e('-1')).toMatch(/negative/);
    expect(e('1,5')).toMatch(/no commas/);
    expect(e('1,234.5')).toMatch(/no commas/);
    expect(e('1e3')).toMatch(/Scientific/);
    expect(e('+1')).toMatch(/plus/);
    expect(e('.5')).toMatch(/0\.5/);
    expect(e('5.')).toMatch(/trailing dot/);
    expect(e('abc')).toMatch(/plain decimal/);
    expect(e('1 000')).toMatch(/no commas, spaces/);
    expect(e('NaN')).toMatch(/Scientific|plain/);
    expect(e('Infinity')).toMatch(/plain/);
    expect(e('1.2.3')).toMatch(/plain/);
    expect(e('١٢')).toMatch(/plain/); // non-ASCII digits
  });
});

describe('koinuToDoge', () => {
  it('formats exactly', () => {
    const r = koinuToDoge('1250000000');
    expect(r).toMatchObject({ ok: true, doge: '12.5', dogeFixed: '12.50000000' });
    expect(koinuToDoge('1')).toMatchObject({ doge: '0.00000001' });
    expect(koinuToDoge('0')).toMatchObject({ doge: '0' });
    expect(koinuToDoge('9223372036854775807')).toMatchObject({ doge: '92233720368.54775807' });
    expect(koinuToDoge('9007199254740993')).toMatchObject({ doge: '90071992.54740993' });
  });
  it('round trips with dogeToKoinu', () => {
    for (const v of ['0', '1', '99999999', '100000000', '123456789012345678']) {
      const d = koinuToDoge(v);
      if (!d.ok) throw new Error();
      const back = dogeToKoinu(d.doge);
      expect(back.ok && back.koinuText).toBe(v);
    }
  });
  it('rejects fractions, negatives, text', () => {
    expect(koinuToDoge('1.5')).toMatchObject({ ok: false });
    expect(koinuToDoge('-1')).toMatchObject({ ok: false });
    expect(koinuToDoge('1e3')).toMatchObject({ ok: false });
    expect(koinuToDoge('')).toMatchObject({ ok: false });
    expect(koinuToDoge('0x10')).toMatchObject({ ok: false });
  });
  it('warns above MAX_MONEY', () => {
    expect(koinuToDoge((MAX_MONEY + 1n).toString())).toMatchObject({ ok: true, warning: expect.stringMatching(/MAX_MONEY/) });
  });
});

describe('calculateFee', () => {
  it('226 bytes at the recommended rate is 0.00226 DOGE', () => {
    const r = calculateFee({ sizeBytes: '226', rateDoge: '' });
    expect(r).toMatchObject({ ok: true, feeKoinu: 226000n, fee: '0.00226' });
    if (r.ok) {
      expect(r.feeKoinu).toBe(feeForSize(226, RECOMMENDED_FEE_RATE));
      expect(r.minRelayKoinu).toBe(22600n);
    }
  });
  it('custom rate, dust outputs and notes', () => {
    const r = calculateFee({ sizeBytes: '1000', rateDoge: '0.0005', dustOutputs: '2' });
    expect(r).toMatchObject({ ok: true, feeKoinu: 50000n, dustPenaltyKoinu: 2000000n });
    if (r.ok) {
      expect(r.notes.join(' ')).toMatch(/below the default minimum relay/);
      expect(r.notes.join(' ')).toMatch(/2 output\(s\) add 0\.02/);
      expect(r.minRelayKoinu).toBe(100000n + 2000000n);
    }
    expect(calculateFee({ sizeBytes: '300', rateDoge: '10' })).toMatchObject({ ok: true, notes: [expect.stringMatching(/high/)] });
  });
  it('minimum is at least 1 koinu', () => {
    expect(calculateFee({ sizeBytes: '1', rateDoge: '0.00000001' })).toMatchObject({ ok: true, feeKoinu: 1n });
  });
  it('errors', () => {
    expect(calculateFee({ sizeBytes: '', rateDoge: '' })).toMatchObject({ ok: false });
    expect(calculateFee({ sizeBytes: '0', rateDoge: '' })).toMatchObject({ ok: false });
    expect(calculateFee({ sizeBytes: '1.5', rateDoge: '' })).toMatchObject({ ok: false });
    expect(calculateFee({ sizeBytes: '2000000', rateDoge: '' })).toMatchObject({ ok: false });
    expect(calculateFee({ sizeBytes: '100', rateDoge: 'x' })).toMatchObject({ ok: false, error: expect.stringMatching(/Fee rate/) });
    expect(calculateFee({ sizeBytes: '100', rateDoge: '', dustOutputs: '-1' })).toMatchObject({ ok: false });
  });
});

describe('policy table and presets', () => {
  const rows = policyTable();
  it('shows core constants with their citations', () => {
    const by = (c: string) => rows.find((r) => r.constant === c)!;
    expect(by('RECOMMENDED_FEE_RATE').amount).toBe('0.01 DOGE/kB');
    expect(by('MIN_RELAY_FEE_RATE').amount).toBe('0.001 DOGE/kB');
    expect(by('SOFT_DUST_LIMIT').amount).toBe('0.01 DOGE');
    expect(by('HARD_DUST_LIMIT').amount).toBe('0.001 DOGE');
    expect(by('DEFAULT_MAX_TX_FEE').amount).toBe('100 DOGE');
    expect(by('HIGH_FEE_RATE').amount).toBe('10 DOGE/kB');
    expect(by('MAX_OP_RETURN_RELAY').amount).toMatch(/^83 bytes/);
    expect(by('RECOMMENDED_FEE_RATE').source).toBe('src/policy/policy.h:23 RECOMMENDED_MIN_TX_FEE = COIN / 100; doc/fee-recommendation.md:17');
    expect(rows.every((r) => r.source.length > 0)).toBe(true);
  });
  it('presets use the core estimator (226 and 297 bytes as documented)', () => {
    const p = sizePresets();
    expect(p[0]!.bytes).toBe(226);
    expect(p[2]!.bytes).toBe(estimateSize({ inputs: [{ type: 'p2sh-multisig', m: 2, n: 3 }], outputs: [{ type: 'p2pkh' }, { type: 'p2pkh' }] }));
  });
});
