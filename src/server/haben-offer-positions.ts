import { z } from 'zod';
import { DeskError } from './errors';

const positionCountLimit = 200;
const amountLimit = 2_147_483_647n;
const basisPoints = 10_000n;

const taxRate = z.union([z.literal(0), z.literal(700), z.literal(1900)]);
export const habenOfferTaxTreatment = z.enum(['regulaer', 'kleinunternehmer']);
export const habenOfferPositionDetails = z.strictObject({
  unit: z.string().trim().min(1).max(10),
  taxRate,
});

type OfferPosition = { name: string; quantity: number; unit_cents: number };
type PositionDetails = z.infer<typeof habenOfferPositionDetails>;
type TaxTreatment = z.infer<typeof habenOfferTaxTreatment>;

export function prepareHabenOfferPositions(
  positions: readonly OfferPosition[], details: readonly PositionDetails[], treatment: TaxTreatment,
) {
  if (!positions.length || positions.length > positionCountLimit) {
    throw new DeskError(422, 'Haben benötigt zwischen 1 und 200 Verkaufspositionen.');
  }
  if (positions.length !== details.length) {
    throw new DeskError(422, 'Bestätige Einheit und Steuersatz für jede Verkaufsposition.');
  }

  const amountsByRate = new Map<PositionDetails['taxRate'], bigint>();
  const lines = positions.map((position, index) => {
    const confirmed = habenOfferPositionDetails.safeParse(details[index]);
    if (!confirmed.success) {
      throw new DeskError(422, `Prüfe Einheit und Steuersatz in Position ${index + 1}.`);
    }
    const { unit, taxRate } = confirmed.data;
    if (treatment === 'kleinunternehmer' && taxRate !== 0) {
      throw new DeskError(422, `Position ${index + 1} benötigt für Kleinunternehmer einen Steuersatz von 0 %.`);
    }
    const amount = BigInt(position.quantity) * BigInt(position.unit_cents);
    amountsByRate.set(taxRate, (amountsByRate.get(taxRate) ?? 0n) + amount);
    return {
      description: position.name,
      quantity: position.quantity * 1_000,
      unit,
      unitPrice: position.unit_cents,
      taxRate,
    };
  });

  let net = 0n;
  let tax = 0n;
  // Haben rundet die Umsatzsteuer auf die Summe je Steuersatz.
  for (const [rate, amount] of amountsByRate) {
    net += amount;
    tax += (amount * BigInt(rate) + basisPoints / 2n) / basisPoints;
  }
  if (net > amountLimit || net + tax > amountLimit) {
    throw new DeskError(422, 'Die Netto- oder Bruttosumme überschreitet den Betragsbereich von Haben.');
  }
  return { lines, net: Number(net), gross: Number(net + tax) };
}
