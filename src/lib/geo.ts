/** Geodesic helpers. Distances are great-circle (haversine); they mirror private.haversine_m in the database. */
export function haversineMeters(lat1:number,lng1:number,lat2:number,lng2:number):number{
  const rad=(d:number)=>d*Math.PI/180;
  const a=Math.sin(rad(lat2-lat1)/2)**2+Math.cos(rad(lat1))*Math.cos(rad(lat2))*Math.sin(rad(lng2-lng1)/2)**2;
  return 2*6371000*Math.asin(Math.min(1,Math.sqrt(a)));
}
export function isValidCoordinate(lat:number,lng:number):boolean{return Number.isFinite(lat)&&Number.isFinite(lng)&&lat>=-90&&lat<=90&&lng>=-180&&lng<=180}
/** Client-side preview only. The database decides what is recorded as verified. */
export function withinRadius(lat:number,lng:number,centreLat:number,centreLng:number,radiusM:number):boolean{
  return isValidCoordinate(lat,lng)&&haversineMeters(lat,lng,centreLat,centreLng)<=radiusM;
}
