/* SAEED Connect v1. Host supplies a limited, frame-bound transport; no general native API. */
(function(g){'use strict';
 const id=x=>{if(typeof x!=='string'||!x.trim()||x.length>128)throw Error('invalid id');return x;};
 function send(message){if(typeof g.__SAEED_READER_SEND__!=='function')return false;g.__SAEED_READER_SEND__(JSON.stringify({v:1,...message}));return true;}
 const api=Object.freeze({version:1,openPage:p=>send({kind:'page.open',pageId:id(p)}),completePage:p=>send({kind:'page.complete',pageId:id(p)}),answer:(q,a)=>{if(!Array.isArray(a)||a.length>100||!a.every(x=>typeof x==='string'&&x.length<=10000))throw Error('invalid answer');return send({kind:'exam.answer',questionId:id(q),answer:[...a]});},finishExam:()=>send({kind:'exam.finish'})});
 Object.defineProperty(g,'SAEEDConnect',{value:api,writable:false,configurable:false});
})(globalThis);
