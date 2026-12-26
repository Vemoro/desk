const sessionChange='desk-session-change';
const oidcPending='desk-oidc-pending';

export function browserSessionChange() {
  return localStorage.getItem(sessionChange);
}

export function recordBrowserSessionChange() {
  try {
    localStorage.setItem(sessionChange,crypto.randomUUID());
  } catch {
    // Anmeldung und Abmeldung funktionieren auch ohne Browser-Speicher.
  }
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
