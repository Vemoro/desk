const sessionChange='desk-session-change';
const oidcPending='desk-oidc-pending';

export function browserSessionChange() {
  try {
    const current=localStorage.getItem(sessionChange);
    if(current!==null) return current;
    const initial=`initial:${crypto.randomUUID()}`;
    localStorage.setItem(sessionChange,initial);
    return initial;
  } catch {
    throw new Error('Der Kalenderdownload benötigt verfügbaren Browser-Speicher.');
  }
}

export function recordBrowserSessionChange() {
  try {
    localStorage.setItem(sessionChange,crypto.randomUUID());
  } catch {
    // Anmeldung und Abmeldung funktionieren auch ohne Browser-Speicher.
  }
}

export function observeBrowserSessionChanges(onChange:()=>void) {
  function storageChanged(event:StorageEvent) {
    if(event.key===sessionChange && event.newValue && !event.newValue.startsWith('initial:') && event.newValue!==event.oldValue) onChange();
  }
  window.addEventListener('storage',storageChanged);
  return ()=>window.removeEventListener('storage',storageChanged);
}

export function beginBrowserOidc() {
  try {
    sessionStorage.setItem(oidcPending,'1');
  } catch {
    // Der externe Anmeldeweg funktioniert auch ohne Browser-Speicher.
  }
}

export function finishBrowserOidc() {
  try {
    if(sessionStorage.getItem(oidcPending)===null) return;
    sessionStorage.removeItem(oidcPending);
    if(new URLSearchParams(location.search).get('oidc')!=='failed') recordBrowserSessionChange();
  } catch {
    // Der externe Anmeldeweg funktioniert auch ohne Browser-Speicher.
  }
}
