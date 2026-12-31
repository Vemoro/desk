import { Fragment } from 'react';
import type { Row } from './client';

const calculationCurrency = new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'});

export function calculationLineCents(quantity:number,unitCents:number) {
  return BigInt(quantity)*BigInt(unitCents);
}

export function calculationTotals(lines:readonly Row[]) {
  let buy=0n;
  let sell=0n;
  for(const line of lines) {
    if(line.kind==='buy') buy+=calculationLineCents(line.quantity,line.unit_cents);
    if(line.kind==='sell') sell+=calculationLineCents(line.quantity,line.unit_cents);
  }
  return {buy,sell};
}

function calculationTotalParts(cents:bigint) {
  const unsigned=cents<0n ? -cents : cents;
  const fraction=(unsigned%100n).toString().padStart(2,'0');
  const whole=cents/100n;
  // Intl preserves the minus sign for negative amounts below one euro.
  const euros=cents<0n && whole===0n ? -0 : whole;
  return calculationCurrency.formatToParts(euros)
    .map(part=>part.type==='fraction' ? {...part,value:fraction} : part);
}

export function formatCalculationTotal(cents:bigint) {
  return calculationTotalParts(cents).map(part=>part.value).join('');
}

export function CalculationAmount({cents}:{cents:bigint}) {
  return calculationTotalParts(cents).map((part,index)=>part.type==='group'
    ? <Fragment key={index}>{part.value}<wbr/></Fragment>
    : part.value);
}
