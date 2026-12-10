/** Cờ RootComponent bật sau khi React hydrate xong. */
export const APP_READY_FLAG = "__XE_APP_READY__";

/**
 * Chạy trước bundle (ES5 thuần):
 * - polyfill API mà framework/bundle gọi nhưng Safari iOS 14–16.3 / Android cũ thiếu
 *   (Object.hasOwn, .at, findLast/findLastIndex, toSorted/toReversed/toSpliced/with,
 *    crypto.randomUUID, Object.groupBy, Promise.withResolvers, AbortSignal.timeout);
 * - nếu sau 12s React chưa hydrate (JS lỗi / chunk 404 / trình duyệt quá cũ) → hiện thanh báo + nút tải lại,
 *   kèm lỗi JS đầu tiên để chụp màn hình gửi kỹ thuật.
 */
export const BOOT_GUARD_SCRIPT = `(function(){try{
if(!Object.hasOwn){Object.hasOwn=function(o,k){return Object.prototype.hasOwnProperty.call(o,k);};}
function at(n){n=Math.trunc(n)||0;if(n<0)n+=this.length;return n<0||n>=this.length?undefined:this[n];}
var taProto=typeof Int8Array==="function"?Object.getPrototypeOf(Int8Array.prototype):null;
[Array.prototype,String.prototype,taProto].forEach(function(p){if(p&&!p.at)Object.defineProperty(p,"at",{value:at,writable:true,configurable:true});});
if(!Array.prototype.findLast){Object.defineProperty(Array.prototype,"findLast",{value:function(f,t){for(var i=this.length-1;i>=0;i--){if(f.call(t,this[i],i,this))return this[i];}return undefined;},writable:true,configurable:true});}
if(!Array.prototype.findLastIndex){Object.defineProperty(Array.prototype,"findLastIndex",{value:function(f,t){for(var i=this.length-1;i>=0;i--){if(f.call(t,this[i],i,this))return i;}return -1;},writable:true,configurable:true});}
if(!Array.prototype.toSorted){Object.defineProperty(Array.prototype,"toSorted",{value:function(fn){return Array.prototype.slice.call(this).sort(fn);},writable:true,configurable:true});}
if(!Array.prototype.toReversed){Object.defineProperty(Array.prototype,"toReversed",{value:function(){return Array.prototype.slice.call(this).reverse();},writable:true,configurable:true});}
if(!Array.prototype.toSpliced){Object.defineProperty(Array.prototype,"toSpliced",{value:function(){var a=Array.prototype.slice.call(this);a.splice.apply(a,arguments);return a;},writable:true,configurable:true});}
if(!Array.prototype.with){Object.defineProperty(Array.prototype,"with",{value:function(i,v){var a=Array.prototype.slice.call(this);var k=Math.trunc(i)||0;if(k<0)k+=a.length;if(k<0||k>=a.length)throw new RangeError("Invalid index");a[k]=v;return a;},writable:true,configurable:true});}
if(!Object.groupBy){Object.groupBy=function(items,fn){var o=Object.create(null);var idx=0;Array.prototype.forEach.call(items,function(x){var k=fn(x,idx++);(o[k]||(o[k]=[])).push(x);});return o;};}
if(typeof Promise==="function"&&!Promise.withResolvers){Promise.withResolvers=function(){var res,rej;var p=new Promise(function(a,b){res=a;rej=b;});return{promise:p,resolve:res,reject:rej};};}
if(typeof AbortSignal==="function"&&!AbortSignal.timeout){AbortSignal.timeout=function(ms){var c=new AbortController();setTimeout(function(){try{c.abort(new DOMException("TimeoutError","TimeoutError"));}catch(e){c.abort();}},ms);return c.signal;};}
if(typeof crypto!=="undefined"&&!crypto.randomUUID){crypto.randomUUID=function(){var b=new Uint8Array(16);if(crypto.getRandomValues){crypto.getRandomValues(b);}else{for(var i=0;i<16;i++)b[i]=Math.floor(Math.random()*256);}b[6]=(b[6]&0x0f)|0x40;b[8]=(b[8]&0x3f)|0x80;var h="";for(var j=0;j<16;j++){h+=(b[j]<16?"0":"")+b[j].toString(16);if(j===3||j===5||j===7||j===9)h+="-";}return h;};}
}catch(e){}
var firstErr="";
function onErr(m){if(!firstErr&&m)firstErr=String(m).slice(0,200);}
window.addEventListener("error",function(e){onErr(e&&(e.message||(e.target&&(e.target.src||e.target.href)&&("Không tải được "+(e.target.src||e.target.href)))));},true);
window.addEventListener("unhandledrejection",function(e){onErr(e&&e.reason&&(e.reason.message||e.reason));});
setTimeout(function(){
if(window.${APP_READY_FLAG})return;
var d=document.createElement("div");
d.setAttribute("style","position:fixed;left:0;right:0;bottom:0;z-index:2147483647;background:#fff7e6;border-top:1px solid #f0b429;padding:14px 16px;font:14px/1.4 -apple-system,system-ui,sans-serif;color:#222;box-shadow:0 -4px 16px rgba(0,0,0,.12)");
var p=document.createElement("div");p.textContent="Trang chưa tải xong. Bấm «Tải lại». Nếu vẫn lỗi, mở bằng Safari/Chrome hoặc cập nhật iOS.";
var b=document.createElement("button");b.textContent="Tải lại";
b.setAttribute("style","margin-top:10px;padding:8px 18px;border:0;border-radius:8px;background:#1d3fb8;color:#fff;font-weight:600;font-size:14px");
b.onclick=function(){var u=location.href.replace(/([?&])_r=\\d+&?/,"$1").replace(/[?&]$/,"");location.replace(u+(u.indexOf("?")<0?"?":"&")+"_r="+Date.now());};
d.appendChild(p);d.appendChild(b);
var s=document.createElement("div");s.setAttribute("style","margin-top:8px;font-size:11px;color:#777;word-break:break-all");
s.textContent=(firstErr?firstErr+" · ":"")+navigator.userAgent;d.appendChild(s);
(document.body||document.documentElement).appendChild(d);
},12000);
})();`;
