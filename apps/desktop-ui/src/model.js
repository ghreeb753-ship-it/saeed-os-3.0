export const nav=['today','study','calendar','works','more'];
export const cards=['progress','upcomingLectures','assignments','tasks','projects','habits','goals','exams','reminders','changes'];
export const themes=[['red','Cyber Red','#ff5366'],['gold','Royal Gold','#eac46b'],['blue','Midnight Blue','#81b5ff'],['emerald','Emerald','#64e0af'],['amoled','Pure AMOLED','#000000'],['white','Pearl White','#f2f1ef']];
export const defaults=()=>({theme:'red',lang:'ar',font:'normal',density:'normal',reduce:false,hideEmpty:false,collapsed:false,order:[...cards],hidden:[]});
export function normalize(raw){const d=defaults();if(!raw||typeof raw!=='object')return d;for(const [key,values] of Object.entries({theme:themes.map(x=>x[0]),lang:['ar','en'],font:['small','normal','large'],density:['normal','compact']}))if(values.includes(raw[key]))d[key]=raw[key];for(const k of ['reduce','hideEmpty','collapsed'])if(typeof raw[k]==='boolean')d[k]=raw[k];if(Array.isArray(raw.order))d.order=[...new Set(raw.order.filter(x=>cards.includes(x))),...cards.filter(x=>!raw.order.includes(x))];if(Array.isArray(raw.hidden))d.hidden=[...new Set(raw.hidden.filter(x=>cards.includes(x)))];return d;}

export function visibleCards(p,snapshot){return p.order.filter(k=>!p.hidden.includes(k)&&!(p.hideEmpty&&(k==='progress'?snapshot.progress.percent===null:!snapshot[k]?.length)));}
export function moveCard(p,k,step){const i=p.order.indexOf(k),j=i+step;if(i<0||j<0||j>=p.order.length||![1,-1].includes(step))return false;[p.order[i],p.order[j]]=[p.order[j],p.order[i]];return true;}
