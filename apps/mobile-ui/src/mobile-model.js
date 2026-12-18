import {nav,defaults,normalize,visibleCards,moveCard} from './model.js';
export {nav,defaults,normalize,visibleCards,moveCard};
export function floatingAction(page){return page==='today'?'cyber':page==='study'?'study-add':null;}
export function loadPreferences(storage){try{return normalize(JSON.parse(storage.getItem('saeed.mobile.preferences.v1')));}catch{return defaults();}}
export function savePreferences(storage,value){storage.setItem('saeed.mobile.preferences.v1',JSON.stringify(normalize(value)));}
