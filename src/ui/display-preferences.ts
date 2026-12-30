type DisplayPreference = 'desk-theme'|'desk-compact-sidebar';

export function readDisplayPreference(key:DisplayPreference) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function saveDisplayPreference(key:DisplayPreference,value:string) {
  try {
    window.localStorage.setItem(key,value);
  } catch {
    // Die gewählte Anzeige bleibt für den geöffneten Tab aktiv.
  }
}
