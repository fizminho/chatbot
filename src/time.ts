export function malaysiaDate(timestamp:number):string{
 const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kuala_Lumpur",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(timestamp));
 const values=new Map(parts.map(part=>[part.type,part.value]));
 return values.get("year")+"-"+values.get("month")+"-"+values.get("day");
}
