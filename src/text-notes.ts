export const notesLimit = 5_000;

export function normalizeNotes(value:string) {
  return value.replace(/\r\n?/g,'\n').trim();
}

export function isNoteText(value:string) {
  return value.isWellFormed() && !value.includes('\0');
}
