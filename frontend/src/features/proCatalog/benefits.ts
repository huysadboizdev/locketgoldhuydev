export type ProApp='spotify'|'youtube'|'soundcloud'|'wink'|'meitu';
export interface ProGift {app:ProApp;text:string;free:boolean}
const fold=(text:string)=>text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').toLowerCase().replace(/^[^a-z0-9]+/,'').trim();
export function splitProBenefits(features:string[]) {
  const benefits:string[]=[],gifts:ProGift[]=[];
  for(const text of features) {
    const normalized=fold(text);
    const app:ProApp|null=/\bspotify\b/.test(normalized)?'spotify':/\byou\s*tube\b/.test(normalized)?'youtube':/\bsound\s*cloud\b/.test(normalized)?'soundcloud':/\bwink\b/.test(normalized)?'wink':/\bmeitu\b/.test(normalized)?'meitu':null;
    const positive=/^(tang|kem|qua tang|mien phi|free|spotify|youtube|soundcloud|wink|meitu)\b/.test(normalized)&&! /\b(khong|chua)\b/.test(normalized);
    if(app&&positive) gifts.push({app,text,free:/^(tang|qua tang|mien phi|free)\b/.test(normalized)});
    else benefits.push(text);
  }
  return {benefits:gifts.length?benefits.filter(text=>!/^qua tang(?: kem theo)?\s*:?$/.test(fold(text))):benefits,gifts};
}
