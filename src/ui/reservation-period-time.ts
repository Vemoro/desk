const formatter=new Intl.DateTimeFormat('de-DE',{
  year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',
  second:'2-digit',timeZoneName:'shortOffset',
});

export function localMinute(date:Date) {
  const year=String(date.getFullYear()).padStart(4,'0');
  const [month,day,hour,minute]=[date.getMonth()+1,date.getDate(),date.getHours(),date.getMinutes()]
    .map(part=>String(part).padStart(2,'0'));
  return `${year}-${month}-${day}T${hour}:${minute}`;
}

export function parseLocalMinute(value:string) {
  return new Date(value.replace(/^(\d{5,6})-/,(_,year:string)=>`+${year.padStart(6,'0')}-`));
}

function localOffsetMilliseconds(date:Date) {
  const localAsUtc=new Date(0);
  localAsUtc.setUTCFullYear(date.getFullYear(),date.getMonth(),date.getDate());
  localAsUtc.setUTCHours(date.getHours(),date.getMinutes(),date.getSeconds(),date.getMilliseconds());
  return localAsUtc.getTime()-date.getTime();
}

export function localTimeProblem(value:string) {
  const instant=parseLocalMinute(value);
  if(!Number.isFinite(+instant) || instant.getSeconds()!==0 || localMinute(instant)!==value) {
    return 'Diese Ortszeit gibt es in der Browser-Zeitzone nicht. Wähle eine andere Uhrzeit.';
  }
  // Historische Zeitzonenwechsel können Sekunden enthalten.
  const offset=localOffsetMilliseconds(instant);
  for(const hours of [-24,24]) {
    const nearby=new Date(+instant+hours*3_600_000);
    const difference=offset-localOffsetMilliseconds(nearby);
    const alternative=new Date(+instant+difference);
    if(difference!==0 && alternative.getSeconds()===0 && localMinute(alternative)===value) {
      return 'Diese Ortszeit kommt am Tag der Zeitumstellung zweimal vor. Wähle eine eindeutige Uhrzeit.';
    }
  }
}

export function reservationPeriodMoment(instant:string) {
  const fraction=/\.(\d+)Z$/.exec(instant)?.[1]?.replace(/0+$/,'');
  return formatter.formatToParts(new Date(instant)).map(part=>
    part.type==='second' && fraction ? `${part.value},${fraction}` : part.value,
  ).join('');
}
