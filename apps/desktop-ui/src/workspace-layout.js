// Desktop display preference; independent of synchronized content and shared mobile settings.
export const workspaceDefaults=()=>({focus:false,sidebarWidth:238});
export function normalizeWorkspace(raw){
 const d=workspaceDefaults();if(!raw||typeof raw!=='object')return d;
 if(typeof raw.focus==='boolean')d.focus=raw.focus;
 if(Number.isFinite(raw.sidebarWidth))d.sidebarWidth= Math.round(Math.max(180,Math.min(420,raw.sidebarWidth)));
 return d;
}
export function resizeWorkspace(layout,value){return normalizeWorkspace({...layout,sidebarWidth:value});}
export function sidebarWidthFromPointer(rect,x,rtl){
 if(!rect||!Number.isFinite(x)||!Number.isFinite(rect.left)||!Number.isFinite(rect.right)||rect.right<rect.left)return 238;
 return normalizeWorkspace({sidebarWidth:rtl?rect.right-x:x-rect.left}).sidebarWidth;
}
export function sidebarKeyboardWidth(current,key,rtl){
 if(key==='Home')return 180;if(key==='End')return 420;
 if(!['ArrowLeft','ArrowRight'].includes(key))return null;
 return resizeWorkspace({},current+(key==='ArrowRight'?1:-1)*(rtl?-1:1)*16).sidebarWidth;
}
export function loadWorkspace(storage){try{return normalizeWorkspace(JSON.parse(storage.getItem('saeed.desktop.workspace.v1')));}catch{return workspaceDefaults();}}
export function storeWorkspace(storage,value){try{storage.setItem('saeed.desktop.workspace.v1',JSON.stringify(normalizeWorkspace(value)));return true;}catch{return false;}}
