import {abi,createClient,isSuccessful} from 'genlayer-js'
import {studionet} from 'genlayer-js/chains'

export const canonical = '0x54311736fc9f08503f6c890dcFf858F048f08924'
export const archive = '0x3DA7562cE511365494e24b0f35bB8110fD41f37A'
const chainId = '0x' + studionet.id.toString(16)
const finalRead = (client,address,functionName,args=[]) => client.readContract({address,functionName,args,transactionHashVariant:'latest-final'})

// The directory exposes sponsors only. Read payees from each finalized round.
export async function* walletRounds(net,wallet,current=()=>true){
  if(!wallet)return
  const mine=a=>a?.toLowerCase()===wallet.toLowerCase()
  let before=0,checked=0
  do{
    const batch=await net.list(before)
    for(let i=0;i<batch.items.length;i+=3){
      if(!current())return
      const group=batch.items.slice(i,i+3)
      const results=await Promise.all(group.map(async r=>{
        const detail=await net.read(r.id)
        const roles=[]
        if(mine(detail.sponsor))roles.push('Sponsor')
        if(Object.values(detail.payees).some(mine))roles.push('Maintainer')
        if(roles.length)return {...r,phase:detail.phase,role:roles.join(' + ')}
      }))
      if(!current())return
      checked+=group.length
      yield {items:results.filter(Boolean),checked,total:batch.total}
    }
    before=batch.next
  }while(before&&current())
}

export function receiptState(receipt, job) {
  const equal = (a,b) => Boolean(a && b && a.toLowerCase() === b.toLowerCase())
  if (!receipt || !equal(receipt.hash || receipt.txId,job.hash) ||
      !equal(receipt.recipient || receipt.to_address,job.address) ||
      !equal(receipt.sender || receipt.from_address,job.wallet)) throw Error('Receipt does not match this transaction')
  const status = receipt.statusName || receipt.status
  if (['CANCELED','CANCELLED','UNDETERMINED','VALIDATORS_TIMEOUT','LEADER_TIMEOUT'].includes(status)) return 'failed'
  if (status !== 'FINALIZED') return status === 'ACCEPTED' ? 'accepted' : 'pending'
  if (!receipt.txExecutionResultName && receipt.txExecutionResult == null) return 'pending'
  return isSuccessful(receipt) ? 'finalized' : 'failed'
}

function decode(value){
  if(value instanceof Map)return Object.fromEntries(Array.from(value,([k,v])=>[k,decode(v)]))
  if(Array.isArray(value))return value.map(decode)
  if(typeof value==='bigint')return Number.isSafeInteger(Number(value))?Number(value):String(value)
  return value
}
export function returnedValue(receipt){
  const payload=receipt.consensus_data?.leader_receipt?.[0]?.result?.payload?.raw
  if(!payload)throw Error('Waiting for the transaction result')
  return decode(abi.calldata.decode(Uint8Array.from(payload)))
}

export function transactionCall(receipt){
  const raw=receipt.data?.calldata?.raw
  if(!raw)throw Error('Transaction inputs unavailable')
  return decode(abi.calldata.decode(Uint8Array.from(raw)))
}

function normalized(value){
  if(Array.isArray(value))return value.map(normalized)
  if(value && typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,normalized(value[k])]))
  return value
}
export function checkInputs(receipt,job){
  const call=transactionCall(receipt)
  if(call['']!==job.op || JSON.stringify(normalized(call.args||[]))!==JSON.stringify(normalized(job.args)))throw Error('Transaction inputs differ')
}
export function checkTransfer(receipt,beneficiary,amount){
  const outgoing=receipt.messages?.[0]
  if(receipt.messages?.length!==1 || !outgoing || outgoing.recipient?.toLowerCase()!==beneficiary ||
      (typeof outgoing.value==='number' && !Number.isSafeInteger(outgoing.value)) || String(outgoing.value)!==amount)throw Error('Check transfer details')
}

export async function matches(state,job,revision,paymentReceipt) {
  const {op,wallet,args,attempt} = job
  const [pkg,app,path,line] = args
  if(job.roundId!=null && job.roundId!==state.round_id)return false
  if(paymentReceipt && op==='reconcile'){
    const proof=await paymentReceipt(job.paymentId)
    return !!job.paymentProof && proof.payment_id===job.paymentId && proof.child===app &&
      proof.recipient===pkg && proof.contract===job.address.toLowerCase() && proof.outcome===job.outcome &&
      JSON.stringify(normalized(proof))===JSON.stringify(normalized(job.paymentProof))
  }
  if(paymentReceipt && ['withdraw','withdraw_for'].includes(op) && job.child){
    const recipient=op==='withdraw_for'?pkg:wallet
    const proof=await paymentReceipt(job.roundId+':'+recipient+':'+attempt)
    if(proof.payment_id)return proof.payment_id===job.roundId+':'+recipient+':'+attempt &&
      proof.child===job.child && proof.parent===job.hash && proof.recipient===recipient &&
      proof.contract===job.address.toLowerCase() && proof.amount===job.amount &&
      ['SUCCESS','ERROR'].includes(proof.outcome)
  }
  if (op==='register') return state.payees[pkg]===wallet
  if (op==='open_round') return state.sponsor===wallet && BigInt(state.pool)===BigInt(job.amount) && state.title===args[5] && JSON.stringify(normalized(state.config.libraries))===JSON.stringify(normalized(args[0])) && JSON.stringify(normalized(state.config.apps))===JSON.stringify(normalized(args[1])) && JSON.stringify(state.config.lock_apps)===JSON.stringify(args[4])
  if (op==='finalize') return state.phase==='settled'
  if(op==='set_relayer')return state.relayers[wallet]===pkg
  if(op==='reconcile'){
    const p=state.payments[pkg]
    return !!p && p.route==='contract' && p.payment_id===job.paymentId && p.child===app &&
      ((job.outcome==='ERROR' && p.status==='recoverable' && BigInt(state.owed[pkg])===BigInt(p.amount)) ||
       (job.outcome==='SUCCESS' && p.status==='delivered' && BigInt(state.owed[pkg])===0n))
  }
  const recipient=op==='withdraw_for'?pkg:wallet
  const payment=state.payments[recipient]
  if (op==='withdraw'||op==='withdraw_for') return payment?.attempt===attempt && payment.amount===job.amount && ['pending','delivered','acknowledged'].includes(payment.status) &&
      (job.roundId==null || payment.payment_id===job.roundId+':'+recipient+':'+attempt) && BigInt(state.owed[recipient])===0n
  if (op==='acknowledge') return payment?.attempt===pkg && payment.status==='acknowledged'
  const claim=state.claims.find(c=>c.package===pkg && c.app===app)
  if (!claim) return false
  const id=job.returnedRevision
  if(!Number.isSafeInteger(id) || id<=job.revision || id>claim.revision || (op==='submit' && id!==1))return false
  const h=await revision(pkg,app,id)
  return h.revision===id && h.event===op && h.actor===wallet && (op==='submit' ? h.evidence.path===path && h.evidence.line===line : h.evidence.contexts.at(-1)?.path===path)
}

export const publishedHash='0x2002ca02a18f79d4851f80ce3f08feb11621e8b7dbe43f7748196041781807f7'
export const reviewMethods=['preview_claim','submit','challenge','respond']

export function validatorVotes(receipt){
  const data=receipt.consensus_data||{}
  const nodes=[...(data.leader_receipt||[]),...(data.validators||[])]
  return Object.entries(data.votes||{}).map(([address,vote])=>{
    const config=nodes.find(n=>n.node_config?.address?.toLowerCase()===address.toLowerCase())?.node_config
    return {address,vote:String(vote).toLowerCase(),leader:receipt.last_leader?.toLowerCase()===address.toLowerCase(),
      model:config?.primary_model?.model||config?.model||''}
  })
}

export function verifyReview({op,args,result,actor},state,record){
  const preview=op==='preview_claim',citation=preview||op==='submit',size=citation?4:3
  const id=args.length===size?1:args[size]
  const p=preview?result:record?.evidence
  if(!reviewMethods.includes(op)||![size,size+1].includes(args.length)||id!==state.round_id||!p||
     args[0]!==p.package||args[1]!==p.app||!Object.hasOwn(state.config.libraries,p.package)||
     !Object.hasOwn(state.config.apps,p.app)||p.commit!==state.config.apps[p.app]||
     (citation?(p.path!==args[2]||p.line!==args[3]):p.contexts.at(-1)?.path!==args[2]))throw Error('Evidence does not match this round and call.')
  if(!preview){
    const key=p.package+':'+p.app
    const claim=state.claims.find(c=>c.id===key)
    if(!claim||result.id!==key||record.actor!==actor||record.event!==op||record.revision!==result.revision||
       !Number.isSafeInteger(record.revision)||record.revision<1||record.revision>claim.revision||
       claim.path!==p.path||claim.line!==p.line||claim.source_hash!==p.source_hash)throw Error('Review revision mismatch.')
  }
  return p
}

export function network(historical=false) {
  const address=historical===true?archive:canonical
  const reader=createClient({chain:studionet})
  const prefix='giveupstream:61999:'+address.toLowerCase()+':'
  let wallet='', client, provider
  const revision=(pkg,app,i,id)=>finalRead(reader,address,'get_revision',[pkg,app,i,id])
  const cache=new Map()
  function jobs(){
    try{for(const key of Object.keys(localStorage))if(key.startsWith(prefix)){
      const job=JSON.parse(localStorage.getItem(key))
      if(job.address===address && key===prefix+job.hash && !cache.has(key))cache.set(key,job)
    }}catch{}
    return [...cache.values()].sort((a,b)=>b.time-a.time)
  }
  function save(job){
    cache.set(prefix+job.hash,job)
    try{localStorage.setItem(prefix+job.hash,JSON.stringify(job))}catch{}
  }
  let checked=false
  async function verify(){
    if(!checked){
      const source=await reader.getContractCode(address)
      const bytes=new TextEncoder().encode(source.replaceAll('\r\n','\n'))
      const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('')
      const expected=historical===true?'c29b691c46c612e2d7af6668908048830614cc6ac33d2584af11c0933eb90864':'f4d8e37e3dc00d00fa24ec4e026ecc91f52c5965b842431078896dd10cc1b85d'
      if(hash!==expected)throw Error('Contract code does not match the Give Upstream build')
      checked=true
    }
  }
  async function list(before=0){
    await verify()
    return finalRead(reader,address,'list_rounds',[before])
  }
  async function read(id=1){
    await verify()
    const state=await finalRead(reader,address,'get_round',[id])
    if(state.round_id!==id)throw Error('Round mismatch')
    return state
  }
  async function connect(selected=window.ethereum){
    provider=selected
    if(!provider) throw Error('Open this page in a browser with an injected wallet')
    const [user]=await provider.request({method:'eth_requestAccounts'})
    if((await provider.request({method:'eth_chainId'})).toLowerCase()!==chainId){
      try{ await provider.request({method:'wallet_switchEthereumChain',params:[{chainId}]}) }
      catch(e){
        if(e.code!==4902)throw e
        await provider.request({method:'wallet_addEthereumChain',params:[{chainId,chainName:studionet.name,rpcUrls:studionet.rpcUrls.default.http,nativeCurrency:studionet.nativeCurrency}]})
        await provider.request({method:'wallet_switchEthereumChain',params:[{chainId}]})
      }
    }
    if((await provider.request({method:'eth_chainId'})).toLowerCase()!==chainId) throw Error('Switch to StudioNet')
    const [active]=await provider.request({method:'eth_accounts'})
    if(active?.toLowerCase()!==user?.toLowerCase()||!active)throw Error('Account changed. Reconnect your wallet.')
    wallet=user.toLowerCase()
    client=createClient({chain:studionet,account:user,provider})
    for(const event of ['accountsChanged','chainChanged'])provider.on?.(event,()=>location.reload())
    return wallet
  }
  async function submit(op,args,state,value=0n){
    if(address===archive)throw Error('Historical rounds are read-only')
    if(!wallet)throw Error('Connect your wallet first')
    await verify()
    if(BigInt(await provider.request({method:'eth_chainId'}))!==61999n)throw Error('Switch to StudioNet')
    const [account]=await provider.request({method:'eth_accounts'})
    if(account?.toLowerCase()!==wallet)throw Error('Reconnect the current account')
    const roundId=op==='open_round'?null:state.round_id
    if(op!=='open_round')args=[...args,roundId]
    const claim=state?.claims.find(c=>c.package===args[0]&&c.app===args[1])
    const beneficiary=op==='withdraw_for'?args[0]:wallet
    if(op==='open_round'&&jobs().some(job=>job.wallet===wallet&&job.op===op&&
      ['pending','accepted','unverified'].includes(job.status)&&job.amount===String(value)&&
      JSON.stringify(normalized(job.args))===JSON.stringify(normalized(args)))){
      throw Error('This funding request is already awaiting confirmation. Check your transaction history.')
    }
    const request={address,functionName:op,args,value}
    const fees=await client.estimateTransactionFeesForWrite(request)
    const hash=await client.writeContract({...request,fees})
    const job={op,address,wallet,hash,args,roundId,time:Date.now(),status:'pending',revision:claim?.revision||0,
      attempt:(state?.payments[beneficiary]?.attempt||0)+1, amount:String(['withdraw','withdraw_for'].includes(op)?state.owed[beneficiary]:value)}
    save(job)
    return job
  }
  async function check(saved){
    const job={...saved}
    const receipt=await reader.getTransaction({hash:job.hash})
    job.status=receiptState(receipt,job)
    if(job.status==='finalized'){
      checkInputs(receipt,job)
      if(job.op==='open_round'){
        job.roundId=returnedValue(receipt)
        if(!Number.isSafeInteger(job.roundId)||job.roundId<1||BigInt(receipt.value)!==BigInt(job.amount))throw Error('Funding details unavailable')
      }
      if(['submit','challenge','respond'].includes(job.op)){
        const record=returnedValue(receipt)
        if(record.id!==job.args[0]+':'+job.args[1] || !Number.isInteger(record.revision))throw Error('Claim ID or revision mismatch')
        job.returnedRevision=record.revision
      }
      if(['withdraw','withdraw_for'].includes(job.op)){
        job.attempt=returnedValue(receipt)
        const beneficiary=job.op==='withdraw'?job.wallet:job.args[0]
        checkTransfer(receipt,beneficiary,job.amount)
        if(receipt.triggered_transactions?.length===1)job.child=receipt.triggered_transactions[0]
      }
      if(job.op==='reconcile'){
        const proof=returnedValue(receipt)
        if(proof.child!==job.args[1]||proof.recipient!==job.args[0]||proof.contract!==address.toLowerCase())throw Error('Payment proof mismatch')
        job.outcome=proof.outcome
        job.paymentId=proof.payment_id
        job.paymentProof=proof
      }
      if(job.op==='preview_claim'){
        job.preview=returnedValue(receipt)
        const state=await read(job.roundId)
        const p=job.preview
        if(p.package!==job.args[0]||p.app!==job.args[1]||p.path!==job.args[2]||p.line!==job.args[3]||p.commit!==state.config.apps[p.app])throw Error('Evidence mismatch')
        job.status='confirmed'
      }else job.status=await matches(await read(job.roundId),job,(...args)=>revision(...args,job.roundId),
        id=>finalRead(reader,address,'get_payment_receipt',[id]))?'confirmed':'unverified'
    }
    save(job)
    return job.status
  }
  async function consensus(hash=publishedHash){
    if(address===canonical && [publishedHash,'0xe0dd51b48228d5a652bd69c735491276fcff0ab2d1e4c94026bb2c97bc63add1','0x847e9966f503ff9ea5ea62f21bbd7ad191932a4958a3aae628ffd730e2dc20a8'].includes(hash.toLowerCase())){
      const report=await network(true).consensus(hash)
      return {...report,archived:true}
    }
    if(!/^0x[0-9a-f]{64}$/i.test(hash))throw Error('Enter a full transaction hash.')
    const r=await reader.getTransaction({hash})
    if(!r)throw Error('Transaction not found on StudioNet.')
    const actor=(r.sender||r.from_address)?.toLowerCase()
    const wallet=hash.toLowerCase()===publishedHash?'0xd05119abef3721122f9eb540123ba506c01667a8':actor
    const status=receiptState(r,{hash,address,wallet})
    if(status!=='finalized')throw Error(status==='failed'?'Transaction did not succeed.':'Waiting for finalization. Try again shortly.')
    const {'':op,args}=transactionCall(r)
    if(!reviewMethods.includes(op)||!Array.isArray(args))throw Error('Use a preview, submission, challenge or response transaction.')
    const roundId=args[op==='preview_claim'||op==='submit'?4:3]??1
    if(!Number.isSafeInteger(roundId)||roundId<1)throw Error('Invalid round ID.')
    const result=returnedValue(r),state=await read(roundId)
    const record=op==='preview_claim'?null:await revision(args[0],args[1],result.revision,roundId)
    const evidence=verifyReview({op,args,result,actor},state,record)
    return {hash,op,actor,roundId,title:state.title,evidence,record,votes:validatorVotes(r),created:r.created_at,
      claim:record?state.claims.find(c=>c.id===result.id):null}
  }
  async function published(){
    const {hash,evidence}=await consensus()
    return {hash,...evidence}
  }
  return {address,connect,read,list,submit,check,jobs,revision,published,consensus}
}
