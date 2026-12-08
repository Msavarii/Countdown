const $=s=>document.querySelector(s), app=$("#app");
const DAYS=["Sun","Mon","Tue","Wed","Thu","Fri","Sat"],MON=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const PRESETS=["#2e7d32","#c0392b","#2563a8","#7b3fa0","#d4a017","#e67e22","#0e9aa7","#d6336c","#6b7a2a","#4b5563"];
const MAX_LIGHT=0.72; // lightest (earliest) event is mixed this far toward white
const BACK='<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>';
const DOTS='<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/></svg>';

const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function api(path,method="GET",body){
  const r=await fetch("/api"+path,{method,headers:body?{"Content-Type":"application/json"}:{},body:body?JSON.stringify(body):undefined,credentials:"same-origin"});
  if(r.status===401&&path!=="/login"){location.hash="#/login";throw new Error("auth")}
  const j=await r.json().catch(()=>({}));
  if(!r.ok)throw new Error(typeof j.detail==="string"?j.detail:"Request failed");
  return j;
}
function parse(s){const [y,m,d]=s.split("-").map(Number);return new Date(y,m-1,d)}
function todayStr(){const n=new Date();return `${n.getFullYear()}-${String(n.getMonth()+1).padStart(2,"0")}-${String(n.getDate()).padStart(2,"0")}`}
function diffDays(s){const a=parse(s),b=parse(todayStr());return Math.round((Date.UTC(a.getFullYear(),a.getMonth(),a.getDate())-Date.UTC(b.getFullYear(),b.getMonth(),b.getDate()))/864e5)}
function fmt(s){const d=parse(s);return `${DAYS[d.getDay()]}, ${MON[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`}
function counter(n){
  if(n===0)return{num:"Today",unit:""};
  const a=Math.abs(n);return{num:a.toLocaleString(),unit:`${a===1?"day":"days"} ${n>0?"left":"ago"}`};
}
// Sequential brightness: rank 0 (earliest) = lightest ... rank n-1 (latest) = full colour
function hex2rgb(h){return[1,3,5].map(i=>parseInt(h.slice(i,i+2),16))}
function shade(base,rank,total){
  const t=total<2?0:(1-rank/(total-1))*MAX_LIGHT;
  const rgb=hex2rgb(base).map(v=>Math.round(v+(255-v)*t));
  const lum=(0.299*rgb[0]+0.587*rgb[1]+0.114*rgb[2])/255;
  return{bg:`rgb(${rgb})`,fg:lum>0.6?"#1f2530":"#fff"};
}
window.addEventListener("hashchange",route);
async function route(){
  closeModal();
  const h=location.hash||"#/";
  if(h==="#/login")return loginView();
  try{await api("/me")}catch{return}
  const m=h.match(/^#\/category\/(\d+)/);
  m?eventsView(+m[1]):categoriesView();
}
function shell(inner){
  app.innerHTML=`<header><div class="bar"><a class="brand" href="#/"><img src="/static/logo.svg" alt="">Countdown</a><span class="spacer"></span><button id="lo">Log out</button></div></header><main>${inner}</main>`;
  $("#lo").onclick=async()=>{await api("/logout","POST",{});location.hash="#/login"};
}
function loginView(){
  app.innerHTML=`<div class="login"><img src="/static/logo.svg" alt=""><h1 style="margin-top:10px">Countdown</h1>
  <form id="f"><input type="text" id="u" placeholder="Username" autocomplete="username" autocapitalize="none" required><input type="password" id="p" placeholder="Password" autocomplete="current-password" required>
  <div class="err" id="e"></div><button class="primary">Sign in</button></form></div>`;
  $("#f").onsubmit=async e=>{e.preventDefault();
    try{await api("/login","POST",{username:$("#u").value,password:$("#p").value});location.hash="#/";route()}
    catch(x){$("#e").textContent=x.message}};
}
async function categoriesView(){
  const cats=await api("/categories");
  shell(`<div class="toolbar"><h1>Categories</h1><span class="spacer"></span><button class="primary" id="add">+ New</button></div>
  <div class="list">${cats.length?cats.map(c=>`<div class="card cat click" data-id="${c.id}"><div class="sw" style="background:${c.color}"></div>
   <div class="info"><div class="name">${esc(c.name)}</div><div class="cnt">${c.count} event${c.count===1?"":"s"}</div></div>
   <button class="iconbtn more" data-more="${c.id}" aria-label="Category options">${DOTS}</button></div>`).join(""):'<div class="empty">No categories yet. Tap “+ New” to start.</div>'}</div>`);
  $("#add").onclick=()=>catModal();
  document.querySelectorAll(".cat").forEach(el=>el.onclick=e=>{
    const b=e.target.closest("button");
    if(b){const c=cats.find(x=>x.id==b.dataset.more);
      return actionSheet(c.name,`${c.count} event${c.count===1?"":"s"}`,()=>catModal(c),
        ()=>confirmDel(`Delete “${c.name}” and its ${c.count} event(s)?`,async()=>{await api("/categories/"+c.id,"DELETE");categoriesView()}))}
    location.hash="#/category/"+el.dataset.id});
}
function catModal(c){
  const col=c?c.color:PRESETS[0];
  openModal(`<h2>${c?"Edit":"New"} category</h2><label>Name</label><input type="text" id="n" maxlength="60" value="${c?esc(c.name):""}">
  <label>Base colour</label><div class="presets"><input type="color" id="c" value="${col}">${PRESETS.map(p=>`<i data-c="${p}" style="background:${p}"></i>`).join("")}</div>
  <div class="legend">Latest event shows the full colour; earlier ones get progressively lighter.</div><div class="err" id="e"></div>
  <div class="row"><button id="x">Cancel</button><button class="primary" id="s">Save</button></div>`);
  document.querySelectorAll(".presets i").forEach(i=>i.onclick=()=>$("#c").value=i.dataset.c);
  $("#x").onclick=closeModal;
  $("#s").onclick=async()=>{try{const b={name:$("#n").value,color:$("#c").value};
    c?await api("/categories/"+c.id,"PUT",b):await api("/categories","POST",b);closeModal();categoriesView()}catch(x){$("#e").textContent=x.message}};
}
let sortMode=localStorage.getItem("sort")||"date_desc";
async function eventsView(cid){
  let data;try{data=await api("/categories/"+cid+"/events")}catch{location.hash="#/";return}
  const{category:cat}=data;
  const evs=data.events.map(e=>({...e,n:diffDays(e.date)}));
  const chrono=[...evs].sort((a,b)=>a.date.localeCompare(b.date)||a.id-b.id);
  chrono.forEach((e,i)=>e.rank=i);
  const sorts={date_desc:(a,b)=>b.rank-a.rank,date_asc:(a,b)=>a.rank-b.rank,near:(a,b)=>Math.abs(a.n)-Math.abs(b.n),far:(a,b)=>Math.abs(b.n)-Math.abs(a.n)};
  evs.sort(sorts[sortMode]||sorts.date_desc);
  shell(`<div class="toolbar"><button class="iconbtn" id="back" aria-label="Back to categories">${BACK}</button><span class="chip"><span class="dot" style="background:${cat.color}"></span><h1>${esc(cat.name)}</h1></span></div>
  <div class="toolbar"><select id="sort" aria-label="Sort"><option value="date_desc">Newest first</option><option value="date_asc">Oldest first</option><option value="near">Closest to today</option><option value="far">Farthest from today</option></select>
  <button class="primary" id="add">+ Add event</button></div>
  <div class="list">${evs.length?evs.map(e=>{const s=shade(cat.color,e.rank,evs.length),c=counter(e.n);
   return`<div class="card ev click" data-id="${e.id}" style="background:${s.bg};color:${s.fg};border-color:rgba(0,0,0,.08)"><div class="left">${e.emoji?esc(e.emoji):"📅"}</div>
   <div class="mid"><div class="title">${esc(e.title)}</div><div class="date">${fmt(e.date)}</div></div>
   <div class="right"><div class="num">${c.num}</div>${c.unit?`<div class="unit">${c.unit}</div>`:""}</div></div>`}).join(""):'<div class="empty">No events yet. Tap “+ Add event”.</div>'}</div>`);
  $("#sort").value=sortMode;$("#sort").onchange=e=>{sortMode=e.target.value;localStorage.setItem("sort",sortMode);eventsView(cid)};
  $("#back").onclick=()=>location.hash="#/";
  $("#add").onclick=()=>evModal(cid);
  document.querySelectorAll(".ev").forEach(el=>el.onclick=()=>{
    const e=evs.find(x=>x.id==el.dataset.id);
    actionSheet(e.title,fmt(e.date),()=>evModal(cid,e),
      ()=>confirmDel(`Delete “${e.title}”?`,async()=>{await api("/events/"+e.id,"DELETE");eventsView(cid)}))});
}
function evModal(cid,e){
  openModal(`<h2>${e?"Edit":"Add"} event</h2><label>Title</label><input type="text" id="t" maxlength="120" value="${e?esc(e.title):""}">
  <label>Emoji (optional)</label><input type="text" id="m" maxlength="8" placeholder="🎉" value="${e?esc(e.emoji):""}">
  <label>Date</label><input type="date" id="d" value="${e?e.date:todayStr()}">
  <div class="err" id="e"></div><div class="row"><button id="x">Cancel</button><button class="primary" id="s">Save</button></div>`);
  $("#x").onclick=closeModal;
  $("#s").onclick=async()=>{try{if(!$("#d").value)throw new Error("Pick a date");const b={title:$("#t").value,emoji:$("#m").value,date:$("#d").value};
    e?await api("/events/"+e.id,"PUT",b):await api(`/categories/${cid}/events`,"POST",b);closeModal();eventsView(cid)}catch(x){$("#e").textContent=x.message}};
}
function openModal(html,sheet){$("#modal-root").innerHTML=`<div class="overlay${sheet?" sheet":""}"><div class="modal">${html}</div></div>`;
  $(".overlay").onclick=e=>{if(e.target.classList.contains("overlay"))closeModal()};document.body.style.overflow="hidden"}
function closeModal(){$("#modal-root").innerHTML="";document.body.style.overflow=""}
function actionSheet(title,sub,onEdit,onDelete){
  openModal(`<div class="grab"></div><h2>${esc(title)}</h2><div class="sub">${esc(sub)}</div>
  <div class="acts"><button class="primary" id="ed">Edit</button><button id="de" style="color:#b42318">Delete</button><button id="ca">Cancel</button></div>`,true);
  $("#ed").onclick=()=>{closeModal();onEdit()};$("#de").onclick=()=>{closeModal();onDelete()};$("#ca").onclick=closeModal;
}
function confirmDel(msg,fn){openModal(`<div class="grab"></div><h2>Delete?</h2><div class="sub">${esc(msg)}</div>
  <div class="acts"><button class="danger" id="y">Delete</button><button id="x">Cancel</button></div>`,true);
  $("#x").onclick=closeModal;$("#y").onclick=async()=>{closeModal();await fn()}}
document.addEventListener("keydown",e=>{if(e.key==="Escape")closeModal()});
route();
