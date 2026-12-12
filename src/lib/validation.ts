/** Original throwing helper (kept for backwards compatibility). */
export function required(value:string,label:string){const v=value.trim();if(!v)throw new Error(label+" is required.");return v;}

/** Form validators below return an error message or null. Server-side constraints remain authoritative. */
export const UUID_RE=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function requiredText(v:string,label:string,max=200):string|null{const t=v.trim();if(!t)return `${label} is required.`;return t.length>max?`${label} must be at most ${max} characters.`:null}
export function optionalEmail(v:string):string|null{const t=v.trim();return !t||/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(t)?null:"Enter a valid email address."}
export function optionalPhone(v:string):string|null{const t=v.trim();return !t||/^\+?[0-9 ()-]{7,20}$/.test(t)?null:"Enter a valid phone number."}
export function optionalCoordinate(v:string,kind:"lat"|"lng"):string|null{
  const t=v.trim();if(!t)return null;const n=Number(t);const max=kind==="lat"?90:180;
  return Number.isFinite(n)&&Math.abs(n)<=max?null:`${kind==="lat"?"Latitude":"Longitude"} must be between -${max} and ${max}.`;
}
export function coordinatePair(lat:string,lng:string):string|null{return (!!lat.trim())!==(!!lng.trim())?"Provide both latitude and longitude, or neither.":null}
export function shiftTimes(startsAt:string,endsAt:string):string|null{
  const s=Date.parse(startsAt),e=Date.parse(endsAt);
  if(Number.isNaN(s)||Number.isNaN(e))return "Enter valid start and end times.";
  if(e<=s)return "The end must be after the start.";
  return e-s>24*3_600_000?"A shift cannot exceed 24 hours.":null;
}
export function firstError(...errors:(string|null)[]):string|null{return errors.find(e=>e!==null)??null}
