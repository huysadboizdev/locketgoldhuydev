type Session = {id:string; seen:boolean; couponIds?:number[]};
const memory=new Map<number,Session>();
const key=(userId:number)=>`login-notice:session:${userId}`;
function read(userId:number):Session|null {
  let raw:unknown;
  try {raw=JSON.parse(localStorage.getItem(key(userId))||'null');}
  catch {return memory.get(userId)||null;}
  if(!raw || typeof raw!=='object') return null;
  const record=raw as Partial<Session>;
  return typeof record.id==='string' && record.id.length>0 && record.id.length<160 && typeof record.seen==='boolean'
    ? {id:record.id,seen:record.seen,couponIds:Array.isArray(record.couponIds)?record.couponIds:[]} : null;
}
function write(userId:number,value:Session) {
  memory.set(userId,value);
  try {localStorage.setItem(key(userId),JSON.stringify(value));}catch{/* Metadata still works in this page lifetime. */}
}
export function beginNoticeSession(userId:number):string {
  const id=globalThis.crypto?.randomUUID?.()||`${Date.now()}-${Math.random().toString(36).slice(2)}`;
  write(userId,{id,seen:false});return id;
}
export function restoreNoticeSession(userId:number):string {return read(userId)?.id||beginNoticeSession(userId);}
export function noticeSeen(userId:number,id:string,couponIds:number[]=[]):boolean {
  const record=read(userId);
  return !record || record.id!==id || (record.seen && couponIds.every(cid=>record.couponIds?.includes(cid)));
}
export function claimNotice(userId:number,id:string,couponIds:number[]=[]):boolean {
  if(noticeSeen(userId,id,couponIds)) return false;
  const previous=read(userId)?.couponIds??[];
  write(userId,{id,seen:true,couponIds:[...new Set([...previous,...couponIds])]});return true;
}
export function clearNoticeSession(userId:number) {memory.delete(userId);try{localStorage.removeItem(key(userId));}catch{/* Optional storage. */}}
