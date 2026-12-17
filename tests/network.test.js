import test from 'node:test'
import assert from 'node:assert/strict'
import { walletRounds, receiptState, matches, canonical, network, validatorVotes, verifyReview, checkInputs, checkTransfer } from '../web/network.js'
import {readFileSync} from 'node:fs'

const job={address:canonical,wallet:'0xabc',hash:'0x123'}
const receipt={recipient:canonical,sender:job.wallet,hash:job.hash,statusName:'FINALIZED',txExecutionResultName:'FINISHED_WITH_RETURN'}
test('acceptance and execution errors cannot show success',()=>{
  assert.equal(receiptState({...receipt,statusName:'ACCEPTED'},job),'accepted')
  assert.equal(receiptState({...receipt,txExecutionResultName:undefined},job),'pending')
  assert.equal(receiptState({...receipt,txExecutionResultName:'FINISHED_WITH_ERROR'},job),'failed')
  assert.equal(receiptState(receipt,job),'finalized')
})
test('other transactions, wallets and deployments fail correlation',()=>{
  for(const k of ['hash','sender','recipient'])assert.throws(()=>receiptState({...receipt,[k]:'other'},job))
})
test('same pair with an earlier revision cannot confirm a new challenge',async()=>{
  const state={payments:{},claims:[{package:'ky',app:'x/app',revision:2}]}
  const action={...job,op:'challenge',args:['ky','x/app','README.md'],revision:2,returnedRevision:3}
  const revision=async()=>({revision:3,event:'challenge',actor:job.wallet,evidence:{contexts:[{path:'README.md'}]}})
  assert.equal(await matches(state,action,revision),false)
  state.claims[0].revision=4
  assert.equal(await matches(state,{...action,returnedRevision:undefined},revision),false)
  assert.equal(await matches(state,{...action,returnedRevision:4},revision),false)
  assert.equal(await matches(state,action,revision),true)
  assert.equal(await matches(state,{...action,wallet:'other'},revision),false)
})
test('payment confirmation checks amount, attempt and returned status',async()=>{
  const pay={status:'pending',amount:'500',attempt:2}
  const state={payments:{[job.wallet]:pay},owed:{[job.wallet]:0}}
  const action={...job,op:'withdraw',args:[],amount:'500',attempt:2}
  assert.equal(await matches(state,action),true)
  assert.equal(await matches(state,{...action,attempt:1}),false)
  assert.equal(await matches(state,{...action,amount:'501'}),false)
  pay.status='recoverable'
  assert.equal(await matches(state,action),false)
})
test('RPC errors preserve pending and permit a later receipt check',async()=>{
  const original=globalThis.fetch
  globalThis.fetch=async()=>{throw Error('timeout')}
  const pending={...job,status:'pending'}
  try{
    await assert.rejects(network(canonical).check(pending))
    assert.equal(pending.status,'pending')
  }finally{globalThis.fetch=original}
})
test('source matches the pinned frontend build',async()=>{
  const code=readFileSync('contracts/give_upstream.py','utf8').replaceAll('\r\n','\n')
  const digest=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(code))).toString('hex')
  assert(readFileSync('web/network.js','utf8').includes(digest))
})

test('outbound message requires a single exact transfer with lossless units',()=>{
  const message={recipient:job.wallet,value:12345}
  const verify=(messages,amount='12345')=>checkTransfer({messages},job.wallet,amount)
  verify([message])
  assert.throws(()=>verify([message,message]))
  assert.throws(()=>verify([{...message,recipient:'0xother'}]))
  assert.throws(()=>verify([message],'12344'))
  assert.throws(()=>verify([{...message,value:1e18}],'1000000000000000000'))
  verify([{...message,value:'1000000000000000000'}],'1000000000000000000')
})

test('calldata must match the submitted method and arguments',()=>{
  const raw=Buffer.from('FgBkd2l0aGRyYXdfZm9yBGFyZ3MN1AIweGQyOTQ4MmNhNmFkYzExNjUzNWQ1YjIzZTc3MzQ3ZTVkMWVmZmFlZmY=','base64')
  const r={data:{calldata:{raw}}}
  const submitted={op:'withdraw_for',args:['0xd29482ca6adc116535d5b23e77347e5d1effaeff']}
  checkInputs(r,submitted)
  assert.throws(()=>checkInputs(r,{...submitted,op:'withdraw'}))
  assert.throws(()=>checkInputs(r,{...submitted,args:[job.wallet]}))
})

test('round IDs and the funded terms must match a new round',async()=>{
  const libs={ky:'sindresorhus/ky'},apps={'app/site':'a'.repeat(40)}
  const creation={...job,op:'open_round',roundId:4,args:[libs,apps,24,48,[],'Runtime'],amount:'12345'}
  const state={sponsor:job.wallet,title:'Runtime',pool:'12345',config:{libraries:libs,apps,lock_apps:[]},round_id:4}
  assert.equal(await matches(state,creation),true)
  assert.equal(await matches({...state,round_id:3},creation),false)
  assert.equal(await matches({...state,config:{...state.config,apps:{}}},creation),false)
  assert.equal(await matches({...state,pool:12346},creation),false)
  assert.equal(network('0x'+'a'.repeat(40)).address,canonical)
})

test('injected EVM wallet switches to StudioNet and rejects account drift',async()=>{
  const wallet='0x'+'a'.repeat(40)
  let chain='0x1',active=wallet
  const provider={request:async({method,params})=>{
    if(method==='eth_requestAccounts')return [wallet]
    if(method==='eth_accounts')return [active]
    if(method==='eth_chainId')return chain
    if(method==='wallet_switchEthereumChain'){chain=params[0].chainId;return null}
    throw Error('Unexpected wallet request')
  }}
  assert.equal(await network().connect(provider),wallet)
  assert.equal(Number(chain),61999)
  active='0x'+'b'.repeat(40)
  await assert.rejects(network().connect(provider),/Account changed/)
})

test('vote map counts the leader once and preserves idle, disagree and unavailable votes',()=>{
  const leader={node_config:{address:'0xAA',primary_model:{model:'configured'}}}
  const votes=validatorVotes({last_leader:'0xaa',consensus_data:{leader_receipt:[leader,leader],validators:[leader],votes:{'0xaa':'agree','0xbb':'idle','0xcc':'disagree'}}})
  assert.deepEqual(votes.map(v=>v.vote),['agree','idle','disagree'])
  assert.equal(votes[0].leader,true)
  assert.equal(votes[0].model,'configured')
  assert.deepEqual(validatorVotes({}),[])
})

const evidence={package:'ky',app:'org/app',commit:'c'.repeat(40),path:'main.js',line:4,source_hash:'a'.repeat(64)}
const round={round_id:1,config:{libraries:{ky:'org/ky'},apps:{'org/app':evidence.commit}},claims:[]}
test('a preview must match its pinned commit, citation and exact round including implicit round 1',()=>{
  const preview={op:'preview_claim',args:['ky','org/app','main.js',4],result:evidence}
  assert.equal(verifyReview(preview,round),evidence)
  const second={...round,round_id:2}
  assert.throws(()=>verifyReview(preview,second))
  assert.equal(verifyReview({...preview,args:[...preview.args,2]},second),evidence)
  for(const delta of [{commit:'other'},{path:'another.js'},{line:5},{app:'other/app'},{package:'other'}]){
    assert.throws(()=>verifyReview({...preview,result:{...evidence,...delta}},round))
  }
  assert.throws(()=>verifyReview({...preview,op:'open_round'},round))
})

test('an inconclusive challenge shows its own review even when the claim remains integrated',()=>{
  const claim={...evidence,id:'ky:org/app',revision:2,verdict:'integrated'}
  const state={...round,claims:[claim]}
  const action={op:'challenge',args:['ky','org/app','test.js',1],actor:'0xabc',result:claim}
  const record={actor:'0xabc',event:'challenge',revision:2,evidence:{...evidence,contexts:[{path:'test.js'}],verdict:'insufficient'}}
  assert.equal(verifyReview(action,state,record).verdict,'insufficient')
  for(const delta of [{revision:1},{actor:'0xdef'},{event:'submit'},{evidence:{...record.evidence,contexts:[]}}]){
    assert.throws(()=>verifyReview(action,state,{...record,...delta}))
  }
  assert.throws(()=>verifyReview({...action,result:{...claim,id:'ky:other/app'}},state,record))
})

test('My rounds reads every page, combines roles and excludes unrelated wallets',async()=>{
  const net={
    list:async before=>({items:(before?[2,1]:[4,3]).map(id=>({id})),total:4,next:before?0:3}),
    read:async id=>({sponsor:id%2?'0xABC':'0xdef',payees:id<3?{a:'0xAbc',b:'0xabc'}:{},phase:'open'})
  }
  const rows=[]
  for await(const group of walletRounds(net,'0xabc'))rows.push(...group.items.map(r=>[r.id,r.role]))
  assert.deepEqual(rows,[[3,'Sponsor'],[2,'Maintainer'],[1,'Sponsor + Maintainer']])
})

test('My rounds skips disconnected wallets and discards reads after switching tabs',async()=>{
  const missing=walletRounds({},'')
  assert.equal((await missing.next()).done,true)
  let active=true
  const net={list:async()=>({items:[{id:1}],next:0}),read:async()=>{active=false;return {sponsor:'0xabc',payees:{}}}}
  assert.equal((await walletRounds(net,'0xabc',()=>active).next()).done,true)
})

test('contract delivery binds the receipt, payment ID and outcome',async()=>{
  const payment={route:'contract',payment_id:'2:0xabc:1',child:'0x123',amount:'40',status:'recoverable'}
  const state={round_id:2,payments:{[job.wallet]:payment},owed:{[job.wallet]:40}}
  const action={op:'reconcile',roundId:2,args:[job.wallet,'0x123',2],paymentId:payment.payment_id,outcome:'ERROR'}
  assert.equal(await matches(state,action),true)
  for(const change of [{roundId:1},{paymentId:'2:0xabc:2'},{args:[job.wallet,'other',2]},{outcome:'SUCCESS'}]){
    assert.equal(await matches(state,{...action,...change}),false)
  }
  state.owed[job.wallet]=0
  assert.equal(await matches(state,action),false)
  payment.status='delivered'
  assert.equal(await matches(state,{...action,outcome:'SUCCESS'}),true)
})

test('archive cannot submit transactions',async()=>{
  await assert.rejects(network(true).submit('withdraw',[],{round_id:1}),/read-only/)
})

test('adding StudioNet also switches wallets that do not select new chains',async()=>{
  const wallet='0x'+'a'.repeat(40),calls=[]
  let chain='0x1',added=false
  const provider={request:async({method,params})=>{
    calls.push(method)
    if(method==='eth_requestAccounts'||method==='eth_accounts')return [wallet]
    if(method==='eth_chainId')return chain
    if(method==='wallet_addEthereumChain'){added=true;return null}
    if(method==='wallet_switchEthereumChain'){
      if(!added)throw Object.assign(Error('Unknown chain'),{code:4902})
      chain=params[0].chainId;return null
    }
    throw Error('Unexpected wallet request')
  }}
  assert.equal(await network().connect(provider),wallet)
  assert.equal(Number(chain),61999)
  assert.equal(calls.filter(x=>x==='wallet_switchEthereumChain').length,2)
})

test('finalized recovery and withdrawal remain confirmed after another attempt',async()=>{
  const wallet=job.wallet,id='2:'+wallet+':1'
  const proof={payment_id:id,contract:canonical.toLowerCase(),recipient:wallet,amount:'40',child:'0xchild',parent:job.hash,outcome:'ERROR'}
  const state={round_id:2,payments:{[wallet]:{route:'contract',payment_id:'2:'+wallet+':2',attempt:2,amount:'40',status:'delivered'}},owed:{[wallet]:0}}
  const stored=async key=>key===id?proof:{}
  const recovery={...job,op:'reconcile',roundId:2,args:[wallet,proof.child,2],paymentId:id,paymentProof:proof,outcome:'ERROR'}
  assert.equal(await matches(state,recovery,null,stored),true)
  const withdrawal={...job,op:'withdraw_for',roundId:2,args:[wallet,2],attempt:1,amount:'40',child:proof.child}
  assert.equal(await matches(state,withdrawal,null,stored),true)
  for(const delta of [{child:'other'},{parent:'other'},{recipient:'other'},{contract:'other'},{amount:'41'},{payment_id:'2:'+wallet+':2'}]){
    const altered=async()=>({...proof,...delta})
    assert.equal(await matches(state,recovery,null,altered),false)
    assert.equal(await matches(state,withdrawal,null,altered),false)
  }
  await assert.rejects(matches(state,recovery,null,async()=>{throw Error('RPC unavailable')}),/RPC unavailable/)
})
