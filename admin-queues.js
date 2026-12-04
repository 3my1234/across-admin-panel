// Adds a "Hide list / Show list" button to every review queue so the queue can be
// folded away while reviewing. The choice is remembered per page in this browser.
(()=>{
  const read=key=>{try{return localStorage.getItem(key)==='1';}catch{return false;}};
  const write=(key,on)=>{try{localStorage.setItem(key,on?'1':'0');}catch{}};
  const setup=()=>{
    document.querySelectorAll('.provider-review-layout').forEach(layout=>{
      const panel=layout.querySelector(':scope>.provider-queue-panel');
      if(!panel||panel.querySelector(':scope>.queue-toggle'))return;
      const page=layout.closest('[data-panel]')?.dataset.panel||'queue',key='atl-admin-queue-collapsed:'+page;
      const button=document.createElement('button');
      button.type='button';button.className='queue-toggle';
      const apply=collapsed=>{
        layout.classList.toggle('queue-collapsed',collapsed);
        button.setAttribute('aria-expanded',String(!collapsed));
        button.innerHTML=collapsed?'<span class="queue-toggle-icon" aria-hidden="true">›</span>Show list':'<span class="queue-toggle-icon" aria-hidden="true">‹</span>Hide list';
      };
      button.addEventListener('click',()=>{const next=!layout.classList.contains('queue-collapsed');write(key,next);apply(next);});
      panel.prepend(button);
      apply(read(key));
    });
  };
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',setup);else setup();
})();
