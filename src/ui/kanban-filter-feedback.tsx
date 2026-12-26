export function KanbanViewFeedback({count,searchActive,assigneeActive,dueActive,sortedByDue}:{
  count:number;searchActive:boolean;assigneeActive:boolean;dueActive:boolean;sortedByDue:boolean;
}) {
  const steps=[
    sortedByDue ? 'wähle „Standard“' : '',
    searchActive ? 'leere die Suche' : '',
    assigneeActive ? 'wähle „Alle“' : '',
    dueActive ? 'wähle „Alle Termine“' : '',
  ].filter(Boolean);
  if(!steps.length) return null;
  const instruction=new Intl.ListFormat('de').format(steps);
  return <div className="kanban-filter-feedback">
    <p className="subtle">{assigneeActive && !searchActive && 'Der Filter kann Karten ausblenden. '}
      Zum Umordnen {instruction}.</p>
    {count===0 && dueActive && <p>Keine Aufgaben für diese Filter.</p>}
    {count===0 && !dueActive && searchActive && <p>Keine Aufgaben für diese Suche.</p>}
    {count===0 && !dueActive && !searchActive && assigneeActive && <p>Keine Aufgaben für diesen Filter.</p>}
  </div>;
}
