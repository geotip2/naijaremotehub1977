"use strict";
// NaijaRemoteHub ebook library: admin approval and membership-gated PDF delivery.
(function () {
  const EBOOKS = [
    {key:"01-your-first-virtual-assistant-client",title:"Your First Virtual Assistant Client",category:"Virtual Assistant",level:0},
    {key:"02-the-professional-va-client-getting-playbook",title:"The Professional VA Client-Getting Playbook",category:"Virtual Assistant",level:1},
    {key:"03-start-freelancing-with-skills-you-already-have",title:"Start Freelancing With Skills You Already Have",category:"Freelancing",level:0},
    {key:"04-freelance-growth-system-better-clients-better-projects",title:"Freelance Growth System: Better Clients, Better Projects",category:"Freelancing",level:1},
    {key:"05-create-content-people-want-to-read-watch-and-share",title:"Create Content People Want to Read, Watch and Share",category:"Content Creation",level:0},
    {key:"06-the-content-engine-strategy-storytelling-and-conversion",title:"The Content Engine: Strategy, Storytelling and Conversion",category:"Content Creation",level:1},
    {key:"07-whatsapp-marketing-for-small-businesses",title:"WhatsApp Marketing for Small Businesses",category:"WhatsApp Marketing",level:0},
    {key:"08-whatsapp-sales-and-retention-playbook",title:"WhatsApp Sales and Retention Playbook",category:"WhatsApp Marketing",level:1},
    {key:"09-canva-design-basics-for-everyday-business",title:"Canva Design Basics for Everyday Business",category:"Canva Design",level:0},
    {key:"10-canva-designers-workflow-brand-systems-and-client-delivery",title:"Canva Designer's Workflow: Brand Systems and Client Delivery",category:"Canva Design",level:1},
    {key:"11-your-remote-work-starter-kit",title:"Your Remote Work Starter Kit",category:"General",level:0},
    {key:"12-remote-career-accelerator-systems-for-sustainable-progress",title:"Remote Career Accelerator: Systems for Sustainable Progress",category:"General",level:1}
  ];
  let memberUnsub = null, adminUnsub = null;
  const byId = id => document.getElementById(id);
  const isAdmin = () => !!(currentUser && userData && userData.is_admin === true);
  const slugFile = name => String(name || "").toLowerCase().replace(/\.pdf$/i,"").replace(/[^a-z0-9-]/g,"");
  function injectAdminPanel() {
    if (!isAdmin() || byId("ebookAdminPanel")) return;
    const host = byId("adminMaterials");
    if (!host) return;
    const panel = document.createElement("section");
    panel.id = "ebookAdminPanel";
    panel.className = "bg-white rounded-2xl p-5 shadow-soft mt-5 border-2 border-green-200";
    panel.innerHTML = '<h2 class="font-extrabold text-xl">📚 NaijaRemoteHub Ebook Library</h2>' +
      '<p class="text-sm text-slate-600 mt-1">Upload the 12 prepared PDFs together. Files are matched by their original filenames. New uploads stay pending until you approve them.</p>' +
      '<div class="mt-3 rounded-xl bg-green-50 p-3 text-sm"><b>Free:</b> one ebook in each of the six sections. <b>Paid:</b> one premium ebook in each section.</div>' +
      '<label class="block text-sm font-bold mt-3" for="ebookBulkFiles">Select all 12 PDF files</label>' +
      '<input id="ebookBulkFiles" class="field mt-1" type="file" accept="application/pdf,.pdf" multiple>' +
      '<button id="ebookUploadBtn" type="button" class="btn btn-green w-full mt-3" onclick="uploadNaijaRemoteHubEbooks()">Upload selected ebooks for approval</button>' +
      '<div id="ebookUploadMsg" class="notice"></div>' +
      '<div class="flex flex-wrap gap-2 mt-3"><button type="button" class="btn btn-light !py-2 text-sm" onclick="approveLegacyMaterials()">Make existing materials visible (one-time migration)</button><button type="button" class="btn btn-light !py-2 text-sm" onclick="loadEbookAdminQueue()">Refresh review queue</button></div>' +
      '<h3 class="font-extrabold mt-5">Ebook approval queue</h3><div id="ebookAdminQueue" class="space-y-2 mt-3">Loading…</div>';
    host.parentElement.insertAdjacentElement("beforebegin", panel);
    loadEbookAdminQueue();
  }
  function injectMemberLibrary() {
    const grid = byId("materialsGrid");
    if (!grid || byId("ebookLibraryCards")) return;
    const wrap = document.createElement("section");
    wrap.className = "mt-8";
    wrap.innerHTML = '<div class="flex flex-wrap items-end justify-between gap-2"><div><h2 class="text-xl font-black">📚 NaijaRemoteHub Ebook Library</h2><p class="text-sm text-slate-600">Practical guides for building remote-work and digital-business skills.</p></div></div><div id="ebookLibraryCards" class="grid md:grid-cols-2 lg:grid-cols-3 gap-4 mt-4"><p class="text-sm text-slate-500">Loading ebooks…</p></div>';
    grid.parentElement.insertAdjacentElement("afterend", wrap);
  }
  async function loadEbookAdminQueue() {
    const box = byId("ebookAdminQueue");
    if (!box || !isAdmin()) return;
    try {
      const snap = await db.collection("materials").where("is_ebook","==",true).get();
      if (snap.empty) { box.innerHTML = '<p class="text-sm text-slate-500">No uploaded ebooks yet.</p>'; return; }
      const docs = snap.docs.slice().sort((a,b)=>String(a.data().title||"").localeCompare(String(b.data().title||"")));
      box.innerHTML = docs.map(doc => {
        const m=doc.data()||{}, status=m.status||"pending", level=Number(m.min_level||0);
        const statusClass=status==="approved"?"bg-green-100 text-green-800":status==="rejected"?"bg-red-100 text-red-800":"bg-amber-100 text-amber-900";
        return '<article class="border rounded-xl p-3"><div class="flex justify-between gap-2 flex-wrap"><div><b>'+safeText(m.title||"Ebook")+'</b><p class="text-xs text-slate-500">'+safeText(m.category||"General")+' · '+(level===0?"All members":"Paid members")+'</p></div><span class="pill '+statusClass+'">'+safeText(status.toUpperCase())+'</span></div><div class="flex flex-wrap gap-2 mt-3">'+
          (status!=="approved"?'<button class="btn btn-green !py-1 text-xs" onclick="reviewNaijaEbook(\''+doc.id+'\',\'approved\')">Approve</button>':"")+
          (status!=="rejected"?'<button class="btn btn-light !py-1 text-xs" onclick="reviewNaijaEbook(\''+doc.id+'\',\'rejected\')">Reject</button>':"")+
          '<button class="btn btn-light !py-1 text-xs text-red-600" onclick="deleteNaijaEbook(\''+doc.id+'\')">Delete</button></div></article>';
      }).join("");
    } catch(e) { box.innerHTML='<p class="text-sm text-red-600">'+safeText(friendlyError(e))+'</p>'; }
  }
  async function uploadNaijaRemoteHubEbooks() {
    if (!isAdmin()) return alert("Admin only.");
    const input=byId("ebookBulkFiles"), files=Array.from(input && input.files || []);
    const msg=byId("ebookUploadMsg"), btn=byId("ebookUploadBtn");
    if (!files.length) return showNotice("ebookUploadMsg","Choose the prepared PDF files first.");
    const matched=new Map(), unknown=[];
    files.forEach(f=>{const key=slugFile(f.name);const item=EBOOKS.find(e=>e.key===key);if(item)matched.set(item.key,f);else unknown.push(f.name)});
    const missing=EBOOKS.filter(e=>!matched.has(e.key));
    if (missing.length || unknown.length) {
      return showNotice("ebookUploadMsg","Please select the exact 12 PDF filenames. Missing: "+missing.map(x=>x.key+".pdf").join(", ")+(unknown.length?"; unrecognised: "+unknown.join(", "):""));
    }
    btn.disabled=true;btn.textContent="Uploading 0/12…";
    let done=0, errors=[];
    for (const item of EBOOKS) {
      const file=matched.get(item.key), ref=db.collection("materials").doc("ebook_"+item.key);
      try {
        const path="ebooks/"+ref.id+"/"+file.name;
        await storage.ref(path).put(file,{contentType:"application/pdf",customMetadata:{uploadedBy:currentUser.uid,ebookKey:item.key}});
        await ref.set({title:item.title,category:item.category,description:item.level===0?"A practical NaijaRemoteHub guide for all members.":"An advanced NaijaRemoteHub guide for paid members.",is_ebook:true,ebook_key:item.key,storage_path:path,pdf_file_name:file.name,pdf_size:file.size,is_free:item.level===0,min_level:item.level,minLevel:item.level,points_cost:0,pointsCost:0,completion_points:0,status:"pending",createdAt:serverTimestamp(),createdBy:currentUser.uid,updatedAt:serverTimestamp()},{merge:true});
      } catch(e) { errors.push(item.title+": "+(e.message||"upload failed")); }
      done++;btn.textContent="Uploading "+done+"/12…";
    }
    btn.disabled=false;btn.textContent="Upload selected ebooks for approval";
    if(errors.length) showNotice("ebookUploadMsg","Upload finished with errors: "+errors.join(" | "));
    else { showNotice("ebookUploadMsg","All 12 PDFs uploaded securely. They are pending admin approval.","success"); input.value=""; }
    loadEbookAdminQueue();
  }
  async function reviewNaijaEbook(id,status) {
    if (!isAdmin() || !["approved","rejected"].includes(status)) return;
    try { await db.collection("materials").doc(id).update({status:status,reviewedAt:serverTimestamp(),reviewedBy:currentUser.uid}); await loadEbookAdminQueue(); }
    catch(e) { alert(friendlyError(e)); }
  }
  async function deleteNaijaEbook(id) {
    if(!isAdmin() || !confirm("Delete this ebook and its stored PDF?")) return;
    try { const ref=db.collection("materials").doc(id), snap=await ref.get(), m=snap.data()||{}; if(m.storage_path) await storage.ref(m.storage_path).delete().catch(()=>{}); await ref.delete(); await loadEbookAdminQueue(); }
    catch(e) { alert(friendlyError(e)); }
  }
  async function approveLegacyMaterials() {
    if(!isAdmin() || !confirm("This will mark existing non-ebook learning materials as approved so they remain visible to members. Continue?")) return;
    try {
      const snap=await db.collection("materials").get(), docs=snap.docs.filter(d=>!(d.data()||{}).is_ebook && !(d.data()||{}).status);
      for(let i=0;i<docs.length;i+=450){const batch=db.batch();docs.slice(i,i+450).forEach(d=>batch.update(d.ref,{status:"approved"}));await batch.commit();}
      showNotice("ebookUploadMsg","Existing learning materials migrated: "+docs.length+".","success");
    } catch(e) { showNotice("ebookUploadMsg",friendlyError(e)); }
  }
  async function downloadNaijaEbook(id) {
    if(!currentUser || !userData) return openAuth("login");
    const doc=ebookCache.find(d=>d.id===id);if(!doc)return alert("Ebook not found. Refresh and try again.");
    const m=doc.data()||{}, min=Number(m.min_level||0);
    if(m.status!=="approved")return alert("This ebook is awaiting admin approval.");
    if(getUserLevel(userData)<min)return alert("This ebook is available to paid members. Upgrade your membership to download it.");
    try {
      const bytes=await storage.ref(m.storage_path).getBytes(30*1024*1024);
      const blob=new Blob([bytes],{type:"application/pdf"}), url=URL.createObjectURL(blob), a=document.createElement("a");
      a.href=url;a.download=m.pdf_file_name||((m.ebook_key||"naijaremotehub-ebook")+".pdf");document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
    } catch(e) { alert("Download failed: "+friendlyError(e)); }
  }
  let ebookCache=[];
  function renderEbookCards(docs) {
    ebookCache=docs||[];
    const box=byId("ebookLibraryCards");if(!box)return;
    if(!ebookCache.length){box.innerHTML='<p class="text-sm text-slate-500">New ebooks will appear here after admin approval.</p>';return;}
    const level=getUserLevel(userData||{});
    box.innerHTML=ebookCache.map(doc=>{
      const m=doc.data()||{}, paid=Number(m.min_level||0)>0, unlocked=level>=Number(m.min_level||0);
      return '<article class="bg-white rounded-2xl border shadow-soft overflow-hidden flex flex-col"><div class="bg-gradient-to-br from-green-900 via-green-700 to-emerald-500 text-white p-5 min-h-40 flex flex-col justify-between"><span class="text-xs tracking-widest font-bold">NAIJAREMOTEHUB · EBOOK</span><div><p class="text-xs opacity-90">'+safeText(m.category||"General")+'</p><h3 class="font-black text-lg leading-tight">'+safeText(m.title||"Ebook")+'</h3></div><p class="text-[10px] font-bold tracking-widest">WRITTEN BY NAIJAREMOTEHUB</p></div><div class="p-4 flex-1 flex flex-col"><span class="pill '+(paid?"bg-amber-100 text-amber-900":"bg-green-100 text-green-800")+'">'+(paid?"PAID MEMBERS ONLY":"ALL MEMBERS")+'</span><p class="text-sm text-slate-600 mt-2 flex-1">'+safeText(m.description||"Practical learning guide.")+'</p><button type="button" class="btn '+(unlocked?"btn-green":"btn-light")+' w-full mt-3" '+(unlocked?'onclick="downloadNaijaEbook(\''+doc.id+'\')"':'disabled')+'>'+(unlocked?"⬇ Download PDF":"🔒 Upgrade to Paid")+'</button></div></article>';
    }).join("");
  }
  function startMemberEbooks() {
    if(memberUnsub)memberUnsub();
    if(!currentUser)return;
    memberUnsub=db.collection("materials").where("is_ebook","==",true).where("status","==","approved").onSnapshot(s=>renderEbookCards(s.docs),e=>{const b=byId("ebookLibraryCards");if(b)b.innerHTML='<p class="text-sm text-red-600">Could not load ebooks: '+safeText(friendlyError(e))+'</p>';});
  }
  function startAdminEbooks() {
    injectAdminPanel();
    if(adminUnsub)adminUnsub();
    if(!isAdmin())return;
    adminUnsub=db.collection("materials").where("is_ebook","==",true).onSnapshot(()=>loadEbookAdminQueue(),()=>{});
  }
  auth.onAuthStateChanged(user=>{
    if(memberUnsub){memberUnsub();memberUnsub=null;}
    if(adminUnsub){adminUnsub();adminUnsub=null;}
    if(!user){ebookCache=[];const b=byId("ebookLibraryCards");if(b)b.innerHTML='<p class="text-sm text-slate-500">Log in to access the ebook library.</p>';return;}
    let tries=0;
    const bootLibrary=()=>{
      if(!userData && tries++<40){setTimeout(bootLibrary,250);return;}
      injectMemberLibrary();
      if(isAdmin())startAdminEbooks();
      else startMemberEbooks();
      if(isAdmin())loadEbookAdminQueue();
    };
    setTimeout(bootLibrary,100);
  });
  window.uploadNaijaRemoteHubEbooks=uploadNaijaRemoteHubEbooks;
  window.reviewNaijaEbook=reviewNaijaEbook;
  window.deleteNaijaEbook=deleteNaijaEbook;
  window.approveLegacyMaterials=approveLegacyMaterials;
  window.loadEbookAdminQueue=loadEbookAdminQueue;
  window.downloadNaijaEbook=downloadNaijaEbook;
})();