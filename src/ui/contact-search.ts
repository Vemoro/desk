export function phoneMatcher(query:string) {
  const digits=/^[\d\s+()-]+$/.test(query) ? query.replace(/\D/g,'') : '';
  return (phone?:string|null)=>Boolean(digits && phone?.replace(/\D/g,'').includes(digits));
}
