const assert=require('node:assert/strict'),fs=require('node:fs');
(async()=>{
 const port=process.env.CDP_PORT||'9224',pages=await(await fetch('http://127.0.0.1:'+port+'/json')).json(),socket=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);
 await new Promise(r=>socket.addEventListener('open',r,{once:true}));let id=0;const pending=new Map();
 socket.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(m.error):p.resolve(m.result);}});
 const send=(method,params={})=>new Promise((resolve,reject)=>{const n=++id;pending.set(n,{resolve,reject});socket.send(JSON.stringify({id:n,method,params}));});
 const run=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
 const wait=async expression=>{for(let i=0;i<50;i++){if(await run(expression))return;await new Promise(r=>setTimeout(r,100));}throw Error('never: '+expression);};
 const shot=async name=>{if(process.env.SHOTS){const {data}=await send('Page.captureScreenshot',{captureBeyondViewport:true});fs.writeFileSync(process.env.SHOTS+'/'+name+'.png',Buffer.from(data,'base64'));}};
 try{
  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument',{source:`
   localStorage.clear();for(const [k,v] of [['role','super_admin'],['adminId','synthetic'],['token','synthetic'],['activeTab','launch']])localStorage.setItem('across.admin.'+k,v);
   window.__calls=[];window.confirm=()=>true;window.prompt=()=>'END NOW';
   window.__launch={launch:{enabled:false,active:false,ends_at:null,post_limit:10,max_images:5,videos_per_listing:2,max_provider_videos:10,video_seconds:60,daily_videos:2,town_hall_rooms:5},load:{capacity_rps:120,slowdown:null,auto_slowdown:2,queue_enabled:true,queue_active:false,monthly_video_minutes:50000,online_people:240,requests_per_second:78,video_minutes:12000,percent_full:65,percent_video:24,fresh:true},approved_businesses:36,waiting:0};
   const real=window.fetch;window.fetch=(url,options={})=>{if(!String(url).includes('/api/v1/'))return real(url,options);const path=String(url);let data={items:[],events:[],ok:true};
    if(path.includes('/admin/session'))data={role:'super_admin',admin_id:'synthetic',full_name:'Fixture'};
    if(path.includes('/admin/launch')){if(options.method==='PUT'){const body=JSON.parse(options.body);__calls.push([path.split('/api/v1')[1],body]);if(body.action==='start')Object.assign(__launch.launch,{active:true,ends_at:null});if(body.action==='schedule_end')__launch.launch.ends_at=body.ends_at;if(body.action==='end_now')__launch.launch.active=false;}data=__launch;}
    return Promise.resolve(new Response(JSON.stringify(data),{status:200,headers:{'Content-Type':'application/json'}}));};`});
  await send('Emulation.setDeviceMetricsOverride',{width:1280,height:1500,deviceScaleFactor:1,mobile:false});
  await send('Page.navigate',{url:'http://127.0.0.1:'+(process.env.HTTP_PORT||'5176')+'/index.html'});
  await wait(`document.querySelector('#launchAdmin')?.textContent.includes('Free launch is OFF')`);
  assert.ok(await run(`document.querySelector('#launchAdmin').textContent.includes('36 approved businesses')`));
  await shot('launch-off');
  await run(`document.querySelector('#launchStart').click()`);await wait(`document.querySelector('#launchAdmin').textContent.includes('Free launch is ON')`);
  await run(`document.querySelector('#launchSchedule').click()`);await wait(`document.querySelector('#launchAdmin').textContent.includes('It ends on')`);
  await shot('launch-on');
  await run(`document.querySelectorAll('#launchAdmin form')[0].requestSubmit()`);await wait(`__calls.length===3`);
  await wait(`!document.querySelector('#launchAdmin button').disabled`);
  await run(`document.querySelectorAll('#launchAdmin form')[1].requestSubmit()`);await wait(`__calls.length===4`);
  await wait(`!document.querySelector('#launchAdmin button').disabled`);
  await run(`document.querySelector('#launchStop').click()`);await wait(`document.querySelector('#launchAdmin').textContent.includes('Free launch is OFF')`);
  const calls=JSON.parse(await run(`JSON.stringify(__calls)`));
  assert.deepEqual(calls[0],['/admin/launch',{action:'start'}]);
  assert.ok(new Date(calls[1][1].ends_at)-Date.now()>30*86400000,'at least 30 days of notice');
  assert.deepEqual(calls[2][1],{action:'limits',post_limit:10,max_images:5,videos_per_listing:2,max_provider_videos:10,video_seconds:60,daily_videos:2,town_hall_rooms:5});
  assert.deepEqual(calls[3],['/admin/launch/load',{capacity_rps:120,monthly_video_minutes:50000,slowdown:null,queue_enabled:true}]);
  assert.deepEqual(calls[4][1],{action:'end_now',confirm:'END NOW'});
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await new Promise(r=>setTimeout(r,200));
  assert.ok(await run(`document.documentElement.scrollWidth<=document.documentElement.clientWidth+1`),'fits a phone');await shot('launch-phone');
  assert.ok(!(await run(`AdminRolePolicy?.tabs?AdminRolePolicy.tabs('catalog_admin').includes('launch'):false`).catch(()=>false)),'super admin only');
  console.log('Free launch page passed: off, on, end date with notice, limits, protections, stop now and phone width.');
 }finally{socket.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
