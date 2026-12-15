// Free launch switch and busy protections. Super Admin only (the server checks too).
(() => {
 const oldLoad=loadTabData,root=()=>$("launchAdmin");
 loadTabData=(tab,options={})=>tab==="launch"?load():oldLoad(tab,options);
 let data=null,busy=false;
 const el=(tag,props={},...children)=>{const node=document.createElement(tag);for(const [key,value] of Object.entries(props)){if(key==="class")node.className=value;else if(key in node)node[key]=value;else node.setAttribute(key,value);}node.append(...children.filter(child=>child!==null&&child!==undefined));return node;};
 const say=(text,bad=false)=>{const status=$("launchStatus");status.textContent=text;status.style.color=bad?"var(--theme-red,#c52a38)":"";};
 const date=value=>new Date(value).toLocaleDateString("en-GB",{day:"numeric",month:"long",year:"numeric"});
 const number=value=>Number(value||0).toLocaleString("en-NG");
 async function load(){
  const token=state.token;say("Loading…");
  try{const next=await request("/api/v1/admin/launch");if(token!==state.token)return;data=next;say("");render();}
  catch(error){if(token===state.token)say(error.message,true);}
 }
 async function save(path,body,done){
  if(busy)return;busy=true;const token=state.token;for(const button of root().querySelectorAll("button"))button.disabled=true;say("Saving…");
  try{const next=await request(path,{method:"PUT",body});if(token!==state.token)return;data=next;render();say(done);}
  catch(error){if(token===state.token){say(error.message,true);render();}}
  finally{busy=false;}
 }
 const field=(label,name,value,help)=>el("label",{},label,el("input",{name,type:"number",value:String(value),min:"0",required:true}),help?el("small",{},help):null);
 const values=form=>Object.fromEntries([...new FormData(form)].map(([key,value])=>[key,Number(value)]));
 const bar=(label,percent,detail)=>{const p=Math.max(0,Math.round(Number(percent)||0)),color=p>=80?"#c52a38":p>=60?"#b7791f":"#00805a";
  return el("div",{style:"margin:14px 0"},el("div",{style:"display:flex;justify-content:space-between;gap:12px;font-weight:600"},el("span",{},label),el("span",{},p+"%")),
   el("div",{role:"progressbar","aria-label":label,"aria-valuemin":"0","aria-valuemax":"100","aria-valuenow":String(Math.min(100,p)),style:"height:10px;border-radius:5px;background:var(--dashboard-line,#dde3ea);overflow:hidden;margin:6px 0"},el("div",{style:`height:100%;width:${Math.min(100,p)}%;background:${color}`})),el("small",{},detail));};
 function launchCard(){
  const l=data.launch,actions=el("div",{class:"form-actions"});
  const card=el("div",{class:"panel"},el("h2",{},l.active?"Free launch is ON":"Free launch is OFF"),
   el("p",{},l.active?`All ${number(data.approved_businesses)} approved businesses list free. Plans and payments are asleep. ${l.ends_at?`It ends on ${date(l.ends_at)}.`:"No end date is set."}`:`Plans work as normal. Turning this on gives all ${number(data.approved_businesses)} approved businesses free listing at once. Drivers with approved documents can go online free.`),actions);
  if(!l.active)actions.append(el("button",{type:"button",id:"launchStart",onclick:()=>{if(confirm("Turn on the free launch for every approved business now?"))void save("/api/v1/admin/launch",{action:"start"},"The free launch is on.");}},"Turn on free launch"));
  else{
   const first=new Date(Date.now()+31*86400000).toISOString().slice(0,10),day=el("input",{type:"date",min:first,value:l.ends_at?l.ends_at.slice(0,10):first,"aria-label":"Last free day"});
   card.append(el("h3",{},"End it with fair notice"),el("p",{},"Choose a day at least 30 days away. The app shows this date to every business. Plans can be bought again in the last week."),
    el("div",{class:"form-actions"},day,el("button",{type:"button",id:"launchSchedule",onclick:()=>{if(!day.value||day.value<first){say("Choose a day at least 30 days away.",true);return;}if(confirm(`End the free launch on ${date(day.value)}?`))void save("/api/v1/admin/launch",{action:"schedule_end",ends_at:day.value+"T22:59:00Z"},"The end date is saved.");}},"Set end date"),
     l.ends_at?el("button",{type:"button",onclick:()=>void save("/api/v1/admin/launch",{action:"start"},"The end date is removed.")},"Remove end date"):null),
    el("details",{},el("summary",{},"Stop it right now (emergency only)"),el("p",{},"Businesses without a plan will show only 1 listing, and drivers without a plan cannot go online. Nothing is deleted."),
     el("button",{type:"button",id:"launchStop",onclick:()=>{const typed=prompt("Type END NOW to stop the free launch immediately.");if(typed!==null)void save("/api/v1/admin/launch",{action:"end_now",confirm:typed.trim()},"The free launch is off.");}},"Stop now")));
  }
  const form=el("form",{onsubmit:event=>{event.preventDefault();void save("/api/v1/admin/launch",{action:"limits",...values(form)},"The limits are saved.");}},
   el("div",{class:"form-grid"},field("Listings for each business","post_limit",l.post_limit),field("Pictures for each listing","max_images",l.max_images),field("Videos for each listing","videos_per_listing",l.videos_per_listing),
    field("Live videos for each business","max_provider_videos",l.max_provider_videos),field("Longest video (seconds)","video_seconds",l.video_seconds),field("New videos a day","daily_videos",l.daily_videos),field("Town Hall requests at once","town_hall_rooms",l.town_hall_rooms)),
   el("div",{class:"form-actions"},el("button",{type:"submit"},"Save limits")));
  card.append(el("h3",{},"What each business gets free"),form);return card;
 }
 function loadCard(){
  const s=data.load,slow=s.slowdown||s.auto_slowdown||1;
  const card=el("div",{class:"panel"},el("h2",{},"How busy ATL is"));
  if(!s.fresh)card.append(el("p",{role:"alert"},"The live reading is old or missing. ATL stays fully open until it returns."));
  card.append(bar("Full",s.percent_full,`${number(s.online_people)} signed-in people in the last few minutes · ${number(Math.round(s.requests_per_second))} requests a second of ${number(s.capacity_rps)} tested`),
   bar("Videos this month",s.percent_video,`About ${number(Math.round(s.video_minutes))} of ${number(s.monthly_video_minutes)} minutes, measured inside the app. Check Cloudflare for the exact bill.`),
   el("p",{},`Phones are checking ${slow===1?"at normal speed":slow===2?"half as often":"a quarter as often"}. ${s.queue_active&&s.queue_enabled?`The waiting line is OPEN: new people are asked to wait (${number(data.waiting)} waiting).`:"New people can join normally."}`),
   el("p",{},"We email you at 60%, 80% and 100%. At 60% phones check less often by themselves. At 100% new people wait in line; people with an account carry on."));
  const speed=el("select",{name:"slowdown"},...[["","Automatic (recommended)"],["1","Always normal"],["2","Half as often"],["4","A quarter as often"]].map(([value,text])=>el("option",{value,selected:String(s.slowdown||"")===value},text)));
  const queue=el("input",{type:"checkbox",name:"queue",style:"width:20px;height:20px;min-height:0;flex:none;margin:0",checked:!!s.queue_enabled});
  const form=el("form",{onsubmit:event=>{event.preventDefault();void save("/api/v1/admin/launch/load",{capacity_rps:Number(form.capacity_rps.value),monthly_video_minutes:Number(form.monthly_video_minutes.value),slowdown:speed.value?Number(speed.value):null,queue_enabled:queue.checked},"The protections are saved.");}},
   el("div",{class:"form-grid"},field("Requests a second we tested","capacity_rps",s.capacity_rps,"Raise this only after a new load test."),field("Video minutes a month","monthly_video_minutes",s.monthly_video_minutes,"1,000 minutes cost about $1, so 50,000 is about $50."),el("label",{},"How often phones check",speed)),
   el("label",{style:"display:flex;gap:10px;align-items:center;justify-content:flex-start;margin:16px 0"},queue,"Use a waiting line for new people when ATL is full"),
   el("div",{class:"form-actions"},el("button",{type:"submit"},"Save protections")));
  card.append(form);return card;
 }
 function render(){const first=launchCard(),second=loadCard();second.style.marginTop="18px";for(const actions of [first,second].flatMap(card=>[...card.querySelectorAll(".form-actions")]))actions.style.cssText="margin:14px 0;gap:10px";root().replaceChildren(first,second);}
 $("launchRefresh").onclick=()=>void load();
})();
