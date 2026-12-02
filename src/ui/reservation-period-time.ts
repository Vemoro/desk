const formatter=new Intl.DateTimeFormat('de-DE',{
  year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',
  second:'2-digit',timeZoneName:'shortOffset',
});

export function reservationPeriodMoment(instant:string) {
  const fraction=/\.(\d+)Z$/.exec(instant)?.[1]?.replace(/0+$/,'');
  return formatter.formatToParts(new Date(instant)).map(part=>
    part.type==='second' && fraction ? `${part.value},${fraction}` : part.value,
  ).join('');
}
