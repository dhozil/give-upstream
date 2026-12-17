import {walletRounds,network,canonical,reviewMethods,publishedHash} from './network.js'
const $=q=>document.querySelector(q)
const icons={branch:'M9 6a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM6 9v6m3 3a3 3 0 1 1-6 0 3 3 0 1 1 6 0Zm12-12a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM18 9c0 5-12 1-12 6',arrow:'M4 12h16m-7-7 7 7-7 7',external:'M5 19 19 5M6 5h13v13',plus:'M12 4v16M4 12h16',menu:'M3 7h18M3 17h18',wallet:'M20 8V6a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a2 2 0 0 1-2-2V6m18 6h-5a2 2 0 0 0 0 4h5',refresh:'M20 4v6h-6M4 20v-6h6M5 9a8 8 0 0 1 15 1M4 14a8 8 0 0 0 15 1',pause:'M8 5v14m8-14v14',play:'M7 4v16l12-8Z',close:'M5 5l14 14M5 19 19 5',box:'M12 2 2 7v10l10 5 10-5V7Zm0 20V12L2 7m10 5 10-5M7 4.5l10 5',copy:'M8 8h12v13H8zM4 16V3h12'}
const icon=k=>'<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="'+icons[k]+'"/></svg>'
document.querySelectorAll('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon))

const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)'),motionTree=$('#tree'),motionButton=$('#motion')
function setFallbackMotion(paused){
  motionTree.classList.toggle('paused',paused)
  motionTree.classList.toggle('motion-opt-in',reduceMotion.matches&&!paused)
  const label=paused?'Play animation':'Pause animation'
  motionButton.setAttribute('aria-label',label);motionButton.title=label
  const path=motionButton.querySelector('path');if(path)path.setAttribute('d',paused?icons.play:icons.pause)
}
setFallbackMotion(reduceMotion.matches)
reduceMotion.addEventListener?.('change',event=>setFallbackMotion(event.matches))

const net=network(), dialog=$('dialog'), providers=new Map(), pending=['pending','accepted','unverified']
const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]))
const phases={open:'Open',review:'In review',response:'Responses',ready:'Ready',settled:'Settled'}
const short=a=>a.slice(0,7)+'…'+a.slice(-5)
const badge=p=>'<span class="badge '+p+'">'+phases[p]+'</span>'
const btn=(action,text,cls='light')=>'<button type="button" class="'+cls+'" data-do="'+action+'">'+text+'</button>'
const date=s=>new Date(s+'Z').toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'short'})
const json=data=>'<pre>'+esc(JSON.stringify(data,(_,v)=>typeof v==='bigint'?String(v):v,2))+'</pre>'
const field=(label,name,more='')=>'<label>'+label+'<input name="'+name+'" required '+more+'></label>'
const select=(label,name,values)=>'<label>'+label+'<select name="'+name+'" required>'+values.map(v=>'<option>'+esc(v)+'</option>').join('')+'</select></label>'
const repository=String.raw`[a-z0-9][a-z0-9._\-]{0,99}/[a-z0-9][a-z0-9._\-]{0,99}`
let wallet='',state=null,listing=null,rows=[],generation=0,busy=false,clock,nextCheck=0,checking=false
function money(value){
  const n=BigInt(value),one=10n**18n
  if(n>0n&&n<10n**12n)return n.toLocaleString('en-US')+' attoGEN'
  const tail=(n%one).toString().padStart(18,'0').replace(/0+$/,'')
  return (n/one).toLocaleString('en-US')+(tail?'.'+tail:'')+' GEN'
}
function notify(text){clearTimeout(clock);$('#notice').textContent=text;$('#notice').hidden=false;clock=setTimeout(()=>$('#notice').hidden=true,5500)}
function modal(title,html){
  $('#dialogContent').innerHTML='<h2 id="modalTitle">'+esc(title)+'</h2>'+html+'<p role="alert" id="err"></p>'
  if(!dialog.open)dialog.showModal()
  dialog.scrollTop=0
}
function problem(error){
  const message=error.code===4001||error.cause?.code===4001?'Wallet request declined.':String(error.details||error.shortMessage||error.message||error).slice(0,220)
  if(dialog.open)$('#err').textContent=message;else if(page==='create')$('#formError').textContent=message;else notify(message)
}
const myRounds=()=>path()[0]==='rounds'&&path()[1]==='my'
async function showMine(version){
  const current=()=>version===generation
  rows=[];listing=null
  if(!wallet){
    $('#count').textContent='Wallet disconnected'
    $('#results').innerHTML='<div class="walletPrompt"><h3>Find your rounds</h3><p>Connect to see rounds you sponsored or joined as a registered maintainer.</p>'+btn('wallet',icon('wallet')+'Connect wallet','solid')+'</div>'
    return
  }
  $('#count').textContent=short(wallet)
  $('#results').textContent='Checking your rounds…'
  listing={scanning:true}
  for await(const group of walletRounds(net,wallet,current)){
    if(!current())return
    rows.push(...group.items)
    listing={...group,scanning:true};showList()
  }
  if(current()){listing.scanning=false;showList()}
}
function showList(){
  if(!listing)return
  const mine=myRounds(),count=mine?rows.length:listing.total
  $('#count').textContent=count+' round'+(count===1?'':'s')+(mine?' · '+short(wallet):' on StudioNet')
  const empty=rows.length?(mine||!listing.next?'No rounds in this phase.':'No matching rounds on this page.'):mine?'You haven’t sponsored a round or registered a package with this wallet yet.':'No rounds yet. Start the first one.'
  const filtered=rows.filter(r=>!phase||r.phase===phase)
  $('#results').innerHTML=filtered.map(r=>
    '<a class="round" href="#round/'+r.id+'"><span class="cube">'+icon('box')+'</span><span class="title"><strong>'+esc(r.title)+'</strong><small>Round #'+r.id+' · '+(r.role?r.role+' · ':'')+esc(r.libraries.join(', '))+'</small></span><span class="total">'+money(r.pool)+'</span>'+badge(r.phase)+icon('arrow')+'</a>').join('')+
    (listing.scanning?'<p>Checking rounds… '+(listing.checked||0)+' of '+(listing.total??'…')+'</p>':!filtered.length?'<p class="empty">'+empty+'</p>':'')+
    (listing.next?btn('more','Load earlier rounds'):'')
}
let phase=''
$('#filter').innerHTML=Object.entries({'':'All phases',...phases}).map(([key,label])=>
  '<button type="button" data-phase="'+key+'" aria-pressed="'+(key===phase)+'">'+label+'</button>').join('')
$('#filter').onclick=e=>{
  const button=e.target.closest('[data-phase]')
  if(!button)return
  phase=button.dataset.phase
  for(const option of $('#filter').children)option.setAttribute('aria-pressed',String(option===button))
  showList()
}
function payments(s){
  const recipients=new Set([s.sponsor,...Object.values(s.payees)])
  const due=Object.values(s.owed).reduce((total,v)=>total+BigInt(v),0n)
  const totals={pending:0n,acknowledged:0n,delivered:0n}
  for(const p of Object.values(s.payments))if(Object.hasOwn(totals,p.status))totals[p.status]+=BigInt(p.amount)
  const sent=totals.pending+totals.acknowledged+totals.delivered
  const reconciled=sent===BigInt(s.reserved)&&due+sent+BigInt(s.unallocated)===BigInt(s.pool)
  const breakdown=Object.entries(totals).filter(([,amount])=>amount>0n).map(([status,amount])=>' · '+money(amount)+' '+status).join('')
  return [...recipients].map(a=>{
    const p=s.payments[a],owed=BigInt(s.owed[a]||0),mine=wallet===a
    const amount=owed||BigInt(p?.amount||0)
    const names=Object.keys(s.payees).filter(k=>s.payees[k]===a)
    if(a===s.sponsor)names.unshift('Sponsor refund')
    let control=owed?'Claimable':'No payout'
    if(owed&&mine)control=btn('withdraw',p?'Retry withdrawal':'Withdraw','solid')
    if(owed&&!mine&&s.relayers[a]===wallet)control=btn('withdraw_for/'+a,'Pay recipient')
    if(p?.status==='pending')control=p.route==='contract'
      ? 'Awaiting child receipt '+btn('reconcile/'+a,'Verify receipt')
      : 'Wallet delivery unverified '+(mine?btn('acknowledge/'+p.attempt,'Review transfer'):'')
    if(p?.status==='delivered')control='Delivered · verified receipt'
    if(p?.status==='recoverable')control='Returned · '+control
    if(p?.status==='acknowledged')control='Acknowledged by recipient'
    return '<div class="row"><div><b>'+esc(names.join(' + '))+'</b><code>'+a+'</code>'+(p?'<small>Attempt '+p.attempt+' · '+esc(p.route)+'</small>'+(p.child?'<details><summary>Child transaction</summary><code>'+esc(p.child)+'</code></details>':''):'')+'</div><strong>'+money(amount)+'</strong><div class="actions">'+control+'</div></div>'
  }).join('')+'<p class="fine">'+(reconciled?'Allocations reconcile':'Allocation mismatch')+' · '+money(due)+' claimable'+breakdown+'. Wallet acknowledgement is a recipient statement. Only verified failed contract calls can reopen a withdrawal.</p>'
}
function renderDetail(){
  if(!state)return
  const s=state,id=s.round_id,libs=Object.keys(s.config.libraries),own=libs.filter(k=>s.payees[k]===wallet),settled=s.phase==='settled'
  const next={open:s.close_at,review:s.respond_at,response:s.settle_at}[s.phase]
  let tools=''
  if(s.phase==='open'){
    if(libs.some(k=>!s.payees[k]))tools+=btn('register','Register package','solid')
    if(own.length)tools+=btn('submit','Submit claim','solid')
    tools+=btn('preview_claim','Preview evidence')
  }
  if(s.phase==='ready')tools+=btn('finalize','Finalize round','solid')
  if(own.length||s.sponsor===wallet)tools+=btn('set_relayer','Manage relayer')
  const tab=['claims','payouts'].includes(path()[2])?path()[2]:'overview'
  const claims=s.claims.map((c,i)=>{
    let action=''
    if(wallet!==s.payees[c.package]&&s.phase==='review'&&c.verdict==='integrated'&&!c.challenge)action=btn('challenge/'+i,'Challenge claim')
    if(wallet===s.payees[c.package]&&s.phase==='response'&&c.challenge&&!c.response)action=btn('respond/'+i,'Respond')
    return `<div class="row"><div><b>${esc(c.package)}</b><small>${esc(c.app)} · Revision ${c.revision}</small></div><span>${verdict(c.verdict)} · ${c.points} pt</span><div class="actions">${action}<a class="light" href="${reviewLink(id,c)}">AI consensus ${icon('arrow')}</a></div></div>`
  }).join('')
  const content={
    overview:`<h3>Eligible packages</h3>${libs.map(k=>`<div class="row"><div><b>${esc(k)}</b><small>${esc(s.config.libraries[k])}</small></div><div>${s.payees[k]?btn('identity/'+k,short(s.payees[k])):'Unregistered'}</div><span>${s.allocation.points[k]} pt · ${money(s.allocation.amounts[k])}</span></div>`).join('')}
    <h3>Applications</h3>${Object.entries(s.config.apps).map(([repo,sha])=>`<div class="row"><div><a class="url" target="_blank" rel="noopener" href="https://github.com/${repo}/tree/${sha}">${repo} ${icon('external')}</a><code>${sha}</code></div>${s.config.lock_apps.includes(repo)?'Lockfile required':''}</div>`).join('')}
    <p class="fine">Submissions close ${date(s.close_at)} · Review ends ${date(s.respond_at)} · Responses end ${date(s.settle_at)} (local time)</p>`,
    claims:`<h3>Adoption claims</h3>${claims||'<p>No reward claims submitted.</p>'}`,
    payouts:settled?'<h3>Payouts</h3>'+payments(s):'<h3>Provisional allocations</h3>'+libs.map(k=>`<div class="row">${esc(k)}<strong>${money(s.allocation.amounts[k])}</strong></div>`).join('')+'<p class="fine">Sponsor refund '+money(s.allocation.refund)+' · Withdrawals open after finalization.</p>'
  }
  $('#detail').innerHTML=`<div class="sectionhead"><a href="#rounds">${icon('arrow')} All rounds</a><div class="actions">${btn('refresh',icon('refresh')+' Refresh')}${btn('export','Export JSON')}</div></div>
    <div class="sectionhead"><h2>${esc(s.title)}</h2>${badge(s.phase)}</div><p>Round #${id} · ${money(s.pool)} · Sponsor <code>${s.sponsor}</code></p>
    ${next?'<p>This window closes '+date(next)+' local time.</p>':''}<div class="actions tools">${tools}</div>
    <div class="tabs">${Object.entries({overview:'Overview',claims:'Claims & AI',payouts:'Payouts'}).map(([k,title])=>`<a href="#round/${id}/${k}" ${tab===k?'aria-current="page"':''}>${title}</a>`).join('')}</div>${content[tab]}`
}
const checks=[
  ['dependency_declared','Runtime dependency declared','Manifest'],
  ['import_verified','Import or require verified','AI'],
  ['functional_usage','Cited line uses the package','AI'],
  ['production_context','Implements a runtime feature','AI'],
  ['example_only','Used only in examples or tests','AI'],
  ['evidence_consistent','Evidence is consistent','AI']
]
const events={preview_claim:'Evidence preview',submit:'Claim submitted',challenge:'Challenge',respond:'Maintainer response'}
const descriptions={integrated:'The package is used in executable code that supports a runtime feature.',example:'The evidence shows usage limited to examples or tests.',insufficient:'The evidence did not establish a consistent runtime use or example-only use.'}
const verdict=v=>'<span class="verdict '+esc(v)+'">'+esc(v)+'</span>'
const voteSummary=votes=>{
  if(!votes.length)return 'Votes unavailable'
  const counts=new Map()
  for(const row of votes)counts.set(row.vote,(counts.get(row.vote)||0)+1)
  return [...counts].map(([v,n])=>n+' '+esc(v)).join(' · ')
}
const marks=votes=>'<span class="marks" aria-hidden="true">'+votes.map(v=>'<i class="'+esc(v.vote)+'"></i>').join('')+'</span>'
const reviewLink=(id,p)=>'#consensus/round/'+id+'/'+p.package+'/'+p.app
function reviewPanel(p,{op,record,claim,votes,hash,actor,created,roundId,title,archived}){
  const preview=op==='preview_claim'
  const files=[['package.json',p.manifest_url,p.manifest_hash],[p.path,p.source_url,p.source_hash],
    ...(p.lock_url?[['package-lock.json',p.lock_url,p.lock_hash]]:[]),...p.contexts.map(c=>[c.path,c.url,c.fingerprint])]
  return `<div class="summary"><div><strong>${esc(p.package)}</strong> ${verdict(p.verdict)}
    <p>${esc(descriptions[p.verdict])}</p><small>${events[op]} ${record?'· Revision '+record.revision:''} · ${p.points} ${preview?'preview ':''}point${p.points===1?'':'s'}${preview?' · No payout or claim created':''}</small></div>
    ${archived?'Archived deployment · '+esc(title):'<a href="#round/'+roundId+'/claims">'+esc(title)+' · #'+roundId+' '+icon('arrow')+'</a>'}</div>
    ${claim?`<p class="fine">Current claim ${verdict(claim.verdict)} · ${claim.points} pt. An inconclusive follow-up preserves the previous supported decision.</p>`:''}
    <div class="reviewGrid"><div><h3>Evidence checks</h3>${checks.map(([key,label,kind])=>{
      const yes=p.checks[key],pass=key==='example_only'?!yes:yes
      return `<div class="criterion"><span>${label} <small>${kind}</small></span><b class="${pass?'good':'warn'}">${yes?'Yes':'No'}</b></div>`
    }).join('')}
    <h3>Cited code</h3><p>${esc(p.app)} · ${esc(p.path)}</p><pre class="source"><span>${p.line}</span>${esc(p.quote)}</pre>
    <p class="fine">Declared version range <code>${esc(p.dependency)}</code>${p.version?' · Locked '+esc(p.version):''}</p>
    <details><summary>Source files and SHA-256 hashes</summary><p>Commit <code>${esc(p.commit)}</code></p>
    ${files.map(([name,url,digest])=>`<p><a class="url" target="_blank" rel="noopener" href="${esc(url)}">${esc(name)} ${icon('external')}</a><code>${esc(digest)}</code></p>`).join('')}</details></div>
    <div>${hash?`<h3>Validator votes</h3><div class="voteLine">${marks(votes)} ${voteSummary(votes)}</div>
    ${votes.map(v=>`<div class="voter"><div><code title="${esc(v.address)}">${esc(short(v.address))}${v.leader?' · Leader':''}</code><small>${esc(v.model||'Model unavailable')}</small></div><b class="${v.vote==='agree'?'good':''}">${esc(v.vote)}</b></div>`).join('')}
    <p class="fine">Idle validators cast no vote. Model names reflect the node configuration in the receipt.</p>
    <details><summary>Finalized transaction</summary><p>Hash<code>${esc(hash)}</code></p><p>Sender<code>${esc(actor)}</code></p><p>Submitted ${esc(new Date(created).toLocaleString())}</p>
    ${votes.map(v=>`<p>${esc(v.vote)}<code>${esc(v.address)}</code></p>`).join('')}</details>`:
    `<h3>Review record</h3><p>${events[op]} · ${date(record.at)}</p><code>${esc(record.actor)}</code><p class="fine">The contract stores the review outcome. Look up its transaction hash above for individual validator votes.</p>`}
    <details><summary>Raw review data</summary>${json(record||p)}</details></div></div>`
}
async function report(parts){
  if(parts[1]!=='round'){
    const data=await net.consensus(parts[1]||publishedHash)
    return reviewPanel(data.evidence,data)+(data.claim&&!data.archived?`<a class="light tools" href="${reviewLink(data.roundId,data.claim)}">Review history</a>`:'')
  }
  const [, ,rawId,pkg,owner,repo,rev]=parts,id=Number(rawId),app=owner+'/'+repo
  const s=await net.read(id),c=s.claims.find(v=>v.package===pkg&&v.app===app)
  if(!c)throw Error('Claim not found in this round.')
  const i=Number(rev||c.revision)
  if(!Number.isSafeInteger(i)||i<1||i>c.revision)throw Error('Invalid revision.')
  const record=await net.revision(pkg,app,i,id),p=record.evidence
  if(record.revision!==i||p.package!==pkg||p.app!==app||p.commit!==s.config.apps[app])throw Error('Review mismatch.')
  const url=reviewLink(id,c)+'/'
  return `<div class="actions tools">${i>1?`<a class="light" href="${url}${i-1}">Previous</a>`:''} Revision ${i} of ${c.revision} ${i<c.revision?`<a class="light" href="${url}${i+1}">Next</a>`:''}</div>`+
    reviewPanel(p,{op:record.event,record,claim:c,roundId:id,title:s.title})
}
$('#lookup').onsubmit=e=>{
  e.preventDefault()
  const hash='#consensus/'+e.target.elements.hash.value.trim().toLowerCase()
  if(location.hash===hash)refresh();else location.hash=hash
}
function showTransactions(){
  const jobs=net.jobs().filter(j=>!wallet||j.wallet===wallet),box=$('#history')
  const n=jobs.filter(j=>pending.includes(j.status)).length
  $('#pending').textContent=n?' ('+n+')':''
  box.innerHTML=jobs.length?jobs.map(j=>`<div class="row"><div><b>${esc(events[j.op]||j.op.replaceAll('_',' '))}</b><code>${esc(j.hash)}</code>${j.child?'<small>Child transaction</small><code>'+esc(j.child)+'</code>':''}</div><strong>${esc(({confirmed:'Execution confirmed',accepted:'Accepted · awaiting finality',unverified:'Checking state'})[j.status]||j.status)}</strong><div class="actions">${reviewMethods.includes(j.op)&&j.status==='confirmed'?`<a class="light" href="#consensus/${esc(j.hash)}">AI consensus ${icon('arrow')}</a>`:''}${j.roundId?`<a href="#round/${Number(j.roundId)}">Round #${Number(j.roundId)}</a>`:''}</div></div>`).join(''):
    '<div class="empty">No transactions here yet. <a href="#rounds" class="url">Explore rounds</a></div>'
}
const path=()=>location.hash.slice(1).split('/')
let page,artLoaded=false
async function refresh(append=false){
  const version=++generation,parts=path(),id=Number(parts[1])
  const target=$(({home:'#proofSummary',round:'#detail',rounds:'#results',consensus:'#report'})[page]||'noscript')
  if(!target)return
  try{
    if(page==='home'){
      const {evidence:p,votes}=await net.consensus()
      if(version===generation)target.innerHTML=`<span>Archived preview · ${esc(p.package)}</span> ${verdict(p.verdict)}<span class="tally">${marks(votes)} ${voteSummary(votes)}</span>`
    }else if(page==='consensus'){
      target.textContent='Reading finalized evidence from StudioNet…'
      const html=await report(parts)
      if(version===generation)target.innerHTML=html
    }else if(page==='round'){
      if(!Number.isSafeInteger(id)||id<1)throw Error('Unknown round.')
      const data=await net.read(id)
      if(version!==generation)return
      state=data;renderDetail()
    }else if(myRounds()){
      await showMine(version)
    }else{
      const batch=await net.list(append?listing.next:0)
      if(version!==generation)return
      listing=batch;rows=append?rows.concat(batch.items):batch.items;showList()
    }
  }catch(e){
    if(version!==generation)return
    if(page==='home'){target.textContent='Preview temporarily unavailable';return}
    if(page==='round')state=null
    if(page==='rounds'){listing=null;$('#count').textContent='Unable to load rounds'}
    target.innerHTML='<p class="empty">Unable to read finalized data. '+esc(e.message.slice(0,150))+' '+btn('refresh','Retry')+(page==='consensus'?'<a href="#consensus">Published preview</a>':'<a href="#rounds">All rounds</a>')+'</p>'
  }
}
function route(){
  dialog.close();menu(false);state=null;resume=''
  const titles={home:'Open-source funding',rounds:'Funding rounds',round:'Round details',create:'Start a round',activity:'Activity',guide:'How it works',consensus:'AI consensus'}
  const name=path()[0]
  page=Object.hasOwn(titles,name)?name:'home'
  document.title=titles[page]+' · Give Upstream'
  document.body.dataset.view=page
  document.querySelectorAll('[data-page]').forEach(el=>el.hidden=el.dataset.page!==page)
  for(const link of $('#links').children){
    if(link.hash==='#'+(['round','create'].includes(page)?'rounds':page))link.setAttribute('aria-current','page')
    else link.removeAttribute('aria-current')
  }
  if(page==='home'&&!artLoaded){
    artLoaded=true
    $('.terrain').innerHTML=Array.from({length:20},(_,i)=>`<path transform="translate(400 340) scale(${.55+i*.052})" d="M-317 23C-301-123-196-103-149-212S52-321 136-251 303-224 334-90 244 32 232 145 98 298-13 260-152 285-233 199-334 124-317 23Z"/>`).join('')
    import('./island.js').catch(()=>$('#motion').hidden=true)
  }
  if(page==='round')$('#detail').textContent='Reading round…'
  if(page==='rounds'){
    const mine=myRounds()
    for(const link of $('#roundTabs').children){
      if(link.hash===(mine?'#rounds/my':'#rounds'))link.setAttribute('aria-current','page')
      else link.removeAttribute('aria-current')
    }
    $('#filter').closest('.actions').hidden=mine&&!wallet
    $('#results').textContent='Reading rounds…';listing=null;rows=[];$('#count').textContent='Finalized onchain records'
  }
  if(page==='create')form('open_round')
  if(page==='consensus')$('#lookup').elements.hash.value=path()[1]?.startsWith('0x')?path()[1]:''
  $('main').focus({preventScroll:true});window.scrollTo(0,0)
  refresh();showTransactions()
}
history.scrollRestoration='manual'
window.addEventListener('hashchange',route)
window.addEventListener('eip6963:announceProvider',({detail})=>{
  if(detail?.provider?.request&&detail.info?.name)providers.set(detail.provider,detail.info.name)
})
window.dispatchEvent(new Event('eip6963:requestProvider'))
let resume='',choices=[]
function walletDialog(action=''){
  resume=action
  if(wallet)return modal('Connected wallet','<code>'+wallet+'</code><p>GenLayer StudioNet · Chain 61999</p>'+btn('disconnect','Disconnect from app'))
  window.dispatchEvent(new Event('eip6963:requestProvider'))
  if(!providers.size&&window.ethereum)for(const p of window.ethereum.providers||[window.ethereum])providers.set(p,p.isMetaMask?'MetaMask':'Browser wallet')
  choices=[...providers]
  modal('Connect wallet','<p>Use an EVM wallet on GenLayer StudioNet. Only test GEN is supported. Connecting does not send a transaction.</p>'+(choices.length?choices.map(([,name],i)=>btn('connect/'+i,icon('wallet')+esc(name))).join(''):'<p>No wallet detected. Open this site in an EVM wallet browser or enable a wallet extension, then try again.</p>'+btn('retry','Check for wallets')))
}
function group(kind){
  const app=kind==='app'
  return '<fieldset data-group="'+kind+'">'+(app?'':field('npm package','pkg','maxlength="100" placeholder="Package name"'))+field(app?'Application repository':'Package repository','repo','placeholder="owner/repository" pattern="'+repository+'"')+
    (app?field('Pinned commit','sha','pattern="[0-9a-f]{40}" placeholder="40 lowercase hex characters"')+'<label class="check"><input type="checkbox" name="lock"> Require package-lock.json</label>':'')+btn('remove','Remove','plain')+'</fieldset>'
}
function evidencePath(value,source=false,excluded=[]){
  const path=value.trim()
  if(path.length>180||!path.split('/').every(part=>/^[a-z0-9][a-z0-9._-]{0,99}$/i.test(part)))throw Error('Use a relative path with valid filename segments.')
  if(source&&!/\.(js|jsx|ts|tsx|mjs|cjs)$/.test(path))throw Error('Choose a JavaScript or TypeScript source file.')
  if(excluded.includes(path))throw Error('Choose a different evidence path at the same commit.')
  return path
}
function form(op,key){
  const create=op==='open_round'
  if(create&&$('#creation form'))return updateCreate()
  if(!create&&!wallet)return walletDialog(op+(key?'/'+key:''))
  const s=state,libs=Object.keys(s?.config.libraries||{}),claim=s?.claims[key]
  let html='',title='',label='Confirm in wallet'
  if(op==='open_round'){
    title='Start a round';label='Fund with test GEN'
    html='<p>Publish these terms and fund the pool in one transaction. They cannot be edited after signing.</p>'+field('Round name','title','minlength="3" maxlength="70" placeholder="Name this round"')+field('Funding pool · GEN','amount','inputmode="decimal" placeholder="0.00"')+
      '<div class="twocol">'+field('Submission hours','hours','type="number" min="1" max="2160" value="168"')+field('Hours per review and response','review','type="number" min="1" max="720" value="48"')+'</div>'+
      '<p>Use lowercase GitHub repository names and unscoped npm packages.</p><div id="libs">'+group('lib')+'</div>'+btn('add/lib',icon('plus')+'Add package')+'<div id="apps">'+group('app')+'</div>'+btn('add/app',icon('plus')+'Add application')
  }else if(op==='register'){
    title='Register package';html=select('npm package','package',libs.filter(k=>!s.payees[k]))+'<p id="marker"></p><code id="proof"></code>'
  }else if(['preview_claim','submit'].includes(op)){
    title=op==='submit'?'Submit claim':'Preview evidence'
    html='<p>'+(op==='submit'?'You can claim each package and application pair once.':'This public transaction evaluates your citation without creating a reward claim.')+'</p>'+select('Package','package',libs.filter(k=>op!=='submit'||s.payees[k]===wallet))+select('Application','app',Object.keys(s.config.apps))+'<p id="source"></p>'+field('Source path at the pinned commit','path','maxlength="180" placeholder="Relative JS or TS file path"')+field('Line number','line','type="number" min="1" max="16000"')
  }else if(op==='respond'||op==='challenge'){
    title=op==='challenge'?'Challenge claim':'Respond to challenge';html='<p>'+esc(claim.package)+' in '+esc(claim.app)+'</p><code>'+claim.commit+'</code>'+field('Additional evidence path at this commit','context','maxlength="180"')
  }else if(op==='set_relayer'){
    title='Manage relayer';html='<p>Authorize another address to request a transfer to you for this round. Clear the field to revoke authorization.</p><label>Relayer address<input name="operator" pattern="0x[a-fA-F0-9]{40}" value="'+esc(s.relayers[wallet])+'"></label>'
  }else if(op==='reconcile'){
    const latest=net.jobs().find(j=>j.roundId===s.round_id&&j.op==='withdraw_for'&&j.args[0]===key&&j.attempt===s.payments[key].attempt&&j.child)
    title='Verify contract delivery';label='Verify receipt'
    html='<p>Use the child transaction created by this withdrawal. A final rejection can restore the allocation once the returned funds are available.</p><code>'+esc(s.payments[key].payment_id)+'</code>'+field('Child transaction hash','child','pattern="0x[a-fA-F0-9]{64}" value="'+esc(latest?.child||'')+'"')
  }else if(op==='acknowledge'){
    title='Acknowledge receipt';html='<p>Confirm only after checking the credit of '+money(s.payments[wallet].amount)+' in your wallet. This records your statement for attempt '+Number(key)+'.</p>';label='I received the funds'
  }else if(op==='finalize'){
    title='Finalize round';html='<p>Lock the following allocations in attoGEN. Each recipient can then withdraw.</p>'+json(s.allocation)
  }else if(['withdraw','withdraw_for'].includes(op)){
    const to=op==='withdraw'?wallet:key
    title='Request withdrawal';html='<p>Send '+money(s.owed[to])+' to this recipient.</p><code>'+to+'</code><p>'+(s.receivers[to]?'Verify the child transaction after finalization.':'Check the wallet credit before acknowledging it. Wallet transfers have no automatic retry.')+'</p>'
  }else return
  if(create){
    $('#creation').innerHTML='<form>'+html+'<p id="formError" role="alert"></p><small id="signer"></small><button class="solid"></button></form>'
    updateCreate()
  }else modal(title,'<form>'+html+'<small>StudioNet · '+(op==='open_round'?'New round':'Round #'+s.round_id)+' · '+short(wallet)+'</small><button class="solid">'+label+'</button></form>')
  const f=$(create?'#creation form':'dialog form')
  if(op==='register'){
    f.elements.package.onchange=()=>{
      const k=f.elements.package.value
      $('#marker').textContent='Publish this exact line in .give-upstream on the main branch of '+s.config.libraries[k]+'. The npm repository must match.'
      $('#proof').textContent='give-upstream '+k+' '+wallet
    };f.elements.package.onchange()
  }
  if(f.querySelector('#source')){
    f.onchange=()=>{
      const app=f.elements.app.value
      $('#source').textContent='Commit '+s.config.apps[app]
      f.querySelector('.solid').disabled=op==='submit'&&s.claims.some(c=>c.package===f.elements.package.value&&c.app===app)
      if(f.querySelector('.solid').disabled)$('#source').textContent+=' · Already submitted'
    };f.onchange()
  }
  f.onsubmit=async e=>{
    e.preventDefault();if(busy)return
    if(!wallet)return walletDialog()
    busy=true;const submit=f.querySelector('.solid');submit.disabled=true;$(create?'#formError':'#err').textContent=''
    try{
      const data=Object.fromEntries(new FormData(f));let args=[],value=0n
      if(op==='open_round'){
        if(!/^\d+(\.\d{1,18})?$/.test(data.amount))throw Error('Enter a positive amount with up to 18 decimal places.')
        const [whole,dec='']=data.amount.split('.');value=BigInt(whole+dec.padEnd(18,'0'))
        if(value<1n||value>=2n**256n)throw Error('Invalid funding amount.')
        const libraries={},apps={},locks=[]
        for(const g of f.querySelectorAll('fieldset')){
          const repo=g.elements.repo.value
          if(!new RegExp('^'+repository+'$').test(repo))throw Error('Use lowercase owner/repository names.')
          if(g.dataset.group==='lib'){
            const name=g.elements.pkg.value
            if(!/^[a-z0-9][a-z0-9._-]{0,99}$/.test(name)||Object.hasOwn(libraries,name)||Object.values(libraries).includes(repo))throw Error('Use distinct unscoped packages and repositories.')
            libraries[name]=repo
          }else{
            const sha=g.elements.sha.value
            if(apps[repo]||Object.values(libraries).includes(repo)||Object.values(apps).includes(sha))throw Error('Use distinct applications and commits.')
            apps[repo]=sha;if(g.elements.lock.checked)locks.push(repo)
          }
        }
        if(!/^[ -~]{3,70}$/.test(data.title.trim()))throw Error('Use 3–70 printable ASCII characters for the round name.')
        args=[libraries,apps,Number(data.hours),Number(data.review),locks,data.title.trim()]
      }
      if(op==='register')args=[data.package]
      if(op==='set_relayer')args=[data.operator.trim().toLowerCase()]
      if(op==='submit'||op==='preview_claim')args=[data.package,data.app,evidencePath(data.path,true),Number(data.line)]
      if(op==='challenge'||op==='respond')args=[claim.package,claim.app,evidencePath(data.context,false,[claim.path,claim.challenge])]
      if(op==='withdraw_for')args=[key]
      if(op==='reconcile')args=[key,data.child.trim().toLowerCase()]
      if(op==='acknowledge')args=[Number(key)]
      const job=await net.submit(op,args,s,value)
      if(create)$('#creation').replaceChildren()
      dialog.close();showTransactions();notify('Submitted · '+short(job.hash));location.hash='#activity'
    }catch(e){problem(e)}finally{busy=false;submit.disabled=false;f.onchange?.()}
  }
}
function updateCreate(){
  $('#signer').textContent='StudioNet · '+(wallet?short(wallet):'Connect your wallet to fund this round.')
  $('#creation .solid').formNoValidate=!wallet
  $('#creation .solid').textContent=wallet?'Fund with test GEN':'Connect wallet'
}
function menu(show){$('#links').classList.toggle('expanded',show);$('#menu').setAttribute('aria-expanded',String(show))}
document.addEventListener('click',async e=>{
  const el=e.target.closest('[data-do]'),[op,key]=(el?.dataset.do||'').split('/')
  if(op==='menu')return menu(!$('#links').classList.contains('expanded'))
  menu(false)
  if(!op||busy)return
  let ownsBusy=false
  try{
    if(op==='motion'){
      if(motionTree.classList.contains('webgl'))return
      setFallbackMotion(!motionTree.classList.contains('paused'))
      return
    }
    if(op==='wallet')return walletDialog()
    if(op==='retry')return walletDialog(resume)
    if(op==='disconnect')return location.reload()
    if(op==='connect'){
      busy=true;ownsBusy=true;el.disabled=true
      wallet=await net.connect(choices[key][0]);$('#wallet').innerHTML=icon('wallet')+esc(short(wallet));dialog.close();renderDetail();showTransactions();if(page==='create')updateCreate()
      if(myRounds()){$('#filter').closest('.actions').hidden=false;refresh()}
      if(resume)form(...resume.split('/'));return
    }
    if(op==='contract'){
      modal('Contract details','<p>GenLayer StudioNet · Chain 61999 · Test GEN</p><code>'+canonical+'</code>'+btn('copy',icon('copy')+'Copy address')+'<p id="balance">Reading finalized balance…</p>')
      const line=$('#balance'),data=await net.list();line.textContent='Contract balance '+money(data.balance)+' · Accounted funds '+money(data.accounted)+(data.accounted===data.balance?'':' · Check pending transfers')
      return
    }
    if(op==='copy'){await navigator.clipboard.writeText(canonical);el.textContent='Copied';return}
    if(op==='refresh'||op==='more'){el.disabled=true;await refresh(op==='more');return}
    if(op==='close')return dialog.close()
    if(op==='add'){
      const box=key==='app'?$('#apps'):$('#libs')
      if(box.children.length>=(key==='app'?20:8))throw Error('Round limit reached.')
      box.insertAdjacentHTML('beforeend',group(key));box.lastChild.querySelector('input').focus();return
    }
    if(op==='remove')return el.closest('fieldset').remove()
    if(op==='identity')return modal('Registration proof',json(state.identities[key]))
    if(op==='export'){
      const a=document.createElement('a');a.download='give-upstream-'+state.round_id+'.json'
      a.href=URL.createObjectURL(new Blob([JSON.stringify({address:canonical,chain:61999,...state},(_,v)=>typeof v==='bigint'?String(v):v,2)],{type:'application/json'}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000);return
    }
    form(op,key)
  }catch(e){problem(e)}finally{if(ownsBusy)busy=false;el.disabled=false}
})
async function poll(){
  if(busy||checking||dialog.open||document.hidden)return
  const jobs=net.jobs().filter(j=>pending.includes(j.status))
  if(!jobs.length)return
  checking=true
  try{
    const batch=Array.from({length:Math.min(jobs.length,4)},(_,i)=>jobs[(nextCheck+i)%jobs.length]);nextCheck=(nextCheck+batch.length)%jobs.length
    const results=await Promise.allSettled(batch.map(job=>net.check(job)))
    showTransactions()
    if(results.some(r=>r.status==='rejected'))notify('Confirmation pending. Retrying automatically.')
    if(results.some(r=>r.value==='confirmed')&&!dialog.open)await refresh()
  }finally{checking=false}
}
setInterval(poll,8000)
setInterval(()=>{
  if(state&&state.phase!=='settled'&&state.phase!=='ready'&&!dialog.open&&!busy&&!checking&&!document.hidden){
    const deadline={open:state.close_at,review:state.respond_at,response:state.settle_at}[state.phase]
    if(Date.now()>=Date.parse(deadline+'Z'))refresh()
  }
},15000)
route()
