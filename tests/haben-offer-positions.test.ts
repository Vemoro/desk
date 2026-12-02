import { expect, test } from 'bun:test';
import { prepareHabenOfferPositions } from '../src/server/haben-offer-positions';

const position = { name: 'Montage', quantity: 2, unit_cents: 10050 };
const normal = { unit: 'Std.', taxRate: 1900 } as const;
const reduced = { unit: 'Stk.', taxRate: 700 } as const;
const withoutTax = { unit: 'Stk.', taxRate: 0 } as const;

test('übergibt bestätigte Einheiten, ganze Mengen in Tausendsteln und unveränderte Netto-Cent', () => {
  expect(prepareHabenOfferPositions([position], [normal], 'regulaer')).toEqual({
    lines: [{ description: 'Montage', quantity: 2000, unit: 'Std.', unitPrice: 10050, taxRate: 1900 }],
    net: 20100,
    gross: 23919,
  });
});

test('rundet die Steuer einmal je Steuersatz und akzeptiert 200 Positionen', () => {
  const tiny = { ...position, quantity: 1, unit_cents: 3 };
  const result = prepareHabenOfferPositions(
    [tiny, tiny, ...Array(198).fill(tiny)],
    [normal, normal, ...Array(198).fill(reduced)],
    'regulaer',
  );
  expect(result.lines).toHaveLength(200);
  expect(result).toMatchObject({ net: 600, gross: 643 });
});

test('lehnt leere oder überlange Listen und fehlende Bestätigungen ab', () => {
  expect(() => prepareHabenOfferPositions([], [], 'regulaer')).toThrow('zwischen 1 und 200');
  expect(() => prepareHabenOfferPositions(Array(201).fill(position), [], 'regulaer')).toThrow('zwischen 1 und 200');
  expect(() => prepareHabenOfferPositions([position], [], 'regulaer')).toThrow('jede Verkaufsposition');
  expect(() => prepareHabenOfferPositions([position], [{ ...normal, unit: '          ' }], 'regulaer')).toThrow('Position 1');
});

test('lehnt Nettoüberlauf und reinen Bruttoüberlauf vor dem Versand ab', () => {
  const large = { ...position, unit_cents: 100_000_000 };
  expect(() => prepareHabenOfferPositions([{ ...large, quantity: 25 }], [withoutTax], 'regulaer')).toThrow('Betragsbereich');
  expect(() => prepareHabenOfferPositions([{ ...large, quantity: 19 }], [normal], 'regulaer')).toThrow('Betragsbereich');
  expect(prepareHabenOfferPositions([{ ...large, quantity: 19 }], [withoutTax], 'regulaer').gross).toBe(1_900_000_000);
});

test('verlangt je Position 0 Prozent bei Kleinunternehmer-Behandlung', () => {
  expect(() => prepareHabenOfferPositions([position], [normal], 'kleinunternehmer')).toThrow('Kleinunternehmer');
  expect(prepareHabenOfferPositions([position], [withoutTax], 'kleinunternehmer').gross).toBe(20100);
});
