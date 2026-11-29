// Account holds: people reported by 3 different users in 30 days are paused automatically.
// The team reviews the reports here and clears the hold when the reports were not fair.
(() => {
 const tab='safety-holds',roles=['super_admin','catalog_admin','moderation_admin'];
 const oldAllowed=allowedTabsForRole;
 allowedTabsForRole=(role=state.role)=>{const tabs=oldAllowed(role);return roles.includes(role)&&!tabs.includes(tab)?[...tabs,tab]:tabs;};
 const oldLoad=loadTabData;
 loadTabData=(name,options={})=>name===tab?loadHolds():oldLoad(name,options);
 const node=(tag,text,className)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(className)el.className=className;return el;};
 const sourceName={marketplace:'Customer and business chat',chat:'Private chat'};
 async function loadHolds(){
  const token=state.token,status=$('safetyHoldsStatus'),root=$('safetyHoldsRows');status.textContent='Loading account holds...';
  try{
   const data=await request('/api/v1/admin/safety/holds');if(token!==state.token)return;
   root.replaceChildren();
   status.textContent=data.items.length?`${data.items.length} account${data.items.length===1?'':'s'} on hold.`:'No accounts are on hold.';
   for(const hold of data.items){
    const card=node('article',undefined,'report-card'),head=node('div',undefined,'section-head');
    head.append(node('h3',hold.name||hold.email||'Account'),node('span',`${hold.reporters} people reported`,'status-pill'));
    card.append(head,node('small',`On hold since ${new Date(hold.created_at).toLocaleString()} · ${[hold.email,hold.phone].filter(Boolean).join(' · ')||'no contact details'}`,'muted'));
    const businesses=(hold.businesses||[]).map(b=>b.name).filter(Boolean);
    card.append(node('p',businesses.length?`Business hidden from customers: ${businesses.join(', ')}`:'No business on this account.'));
    const list=node('ul');
    for(const r of hold.reports||[]){list.append(node('li',`${new Date(r.created_at).toLocaleDateString()} · ${sourceName[r.source]||r.source} · ${r.reason}${r.counts?'':' (did not count: they had not written in that chat)'}`));}
    card.append(list);
    const note=node('input');note.type='text';note.placeholder='Note for the team (why you cleared it)';note.maxLength=1000;note.style.width='100%';
    const clear=node('button','Clear hold (let them use ATL again)');
    clear.onclick=async()=>{
     if(!confirm(`Clear the hold on ${hold.name||hold.email||'this account'}? Their business will show to customers again.`))return;
     clear.disabled=true;
     try{await request(`/api/v1/admin/safety/holds/${hold.user_id}/clear`,{method:'POST',body:{note:note.value.trim()}});if(token===state.token)await loadHolds();}
     catch(error){if(token===state.token){status.textContent=error.message;clear.disabled=false;}}
    };
    card.append(note,clear);root.append(card);
   }
  }catch(error){if(token===state.token)status.textContent=error.message;}
 }
 $('safetyHoldsRefresh').onclick=()=>void loadHolds();
})();
