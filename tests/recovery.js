// Public StudioNet integration. Only disposable, in-memory accounts and simulated funds.
import {createClient,createAccount,isSuccessful} from 'genlayer-js'
import {studionet} from 'genlayer-js/chains'
import {readFileSync} from 'node:fs'
import {setTimeout as sleep} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {canonical,network,checkInputs,returnedValue} from '../web/network.js'

async function retry(fn){
  for(let i=0;;i++)try{return await fn()}catch(e){if(i===5){
    const data=e.cause?.data||e.data
    if(data?.receipt?.result)console.log(Buffer.from(data.receipt.result,'base64').toString().slice(-420))
    throw e
  }await sleep(5000)}
}
async function verify(){
  const net=network(),client=createClient({chain:studionet})
  assert.equal(await client.getChainId(),61999)
  const receiver='0x325619218778031a77bB2262C39163DdF6DebEA8',wallet=receiver.toLowerCase()
  const state=await retry(()=>net.read(1))
  assert.equal(state.sponsor,wallet)
  assert.equal(state.phase,'settled')
  assert.equal(state.owed[wallet],0)
  const payment=state.payments[wallet]
  assert.equal(payment.status,'delivered')
  assert.equal(payment.route,'contract')
  assert.equal(payment.attempt,2)
  const read=(address,functionName,args=[])=>retry(()=>client.readContract({address,functionName,args,transactionHashVariant:'latest-final'}))
  const tx=async(hash,target,method,args,reason='')=>{
    const r=await retry(()=>client.getTransaction({hash}))
    assert.equal(r.hash,hash);assert.equal(r.statusName,'FINALIZED')
    assert.equal(r.recipient.toLowerCase(),target.toLowerCase())
    checkInputs(r,{op:method,args})
    if(reason){
      assert.equal(r.txExecutionResultName,'FINISHED_WITH_ERROR')
      assert.equal(r.consensus_data.leader_receipt[0].result.payload,reason)
    }else assert(isSuccessful(r))
    return r
  }
  const reviews=[
    '0xa0a53b07e85739adc022938d93f44ac514afaf3e330aa7a8ae0ab958bce781b9',
    '0x5ac3d2a4059d039fbe93524d33b52ea4d5a79582bd792fb4aa5978fe5a1b2c92'
  ]
  for(const [index,hash] of reviews.entries()){
    const attempt=index+1,paymentId='1:'+wallet+':'+attempt
    const proof=await read(canonical,'get_payment_receipt',[paymentId])
    const parent=await tx(proof.parent,canonical,'withdraw_for',[wallet,1])
    assert.equal(parent.sender.toLowerCase(),state.relayers[wallet])
    assert.equal(returnedValue(parent),attempt)
    assert.deepEqual(parent.triggered_transactions,[proof.child])
    const child=await tx(proof.child,receiver,'receive_upstream',[paymentId],index?'':'Test receiver declined transfer')
    assert.equal(child.triggered_by,parent.hash)
    assert.equal(child.sender.toLowerCase(),canonical.toLowerCase())
    assert.equal(BigInt(child.value),14761n)
    const review=await tx(hash,canonical,'reconcile',[wallet,child.hash,1])
    assert.deepEqual(proof,returnedValue(review))
    assert.deepEqual(proof,{contract:canonical.toLowerCase(),recipient:wallet,amount:'14761',payment_id:paymentId,
      parent:parent.hash,child:child.hash,outcome:index?'SUCCESS':'ERROR'})
    if(index){assert.equal(payment.child,child.hash);assert.equal(payment.payment_id,paymentId)}
    console.log(paymentId,proof.outcome,child.hash)
  }
  const duplicate=await tx('0xa55e3e88c2dae7fe8dbdebb792f658207585a810eb8048e8563f4c1fe9fdd776',
    canonical,'withdraw_for',[wallet,1],'No amount due')
  assert.equal(duplicate.sender.toLowerCase(),state.relayers[wallet])
  assert.equal(duplicate.triggered_transactions?.length||0,0)
  assert.deepEqual(await read(receiver,'status'),{balance:'14761',deliveries:1,payment:payment.payment_id})
  console.log('Verified both attempts, one delivery and rejected duplicate on',canonical)
}

async function run(){
  if(process.argv[2]==='--verify')return verify()
  assert.equal(process.argv[2],'--deploy-test')
  const wallet=()=>createClient({chain:studionet,account:createAccount()})
  const owner=wallet(),relay=wallet(),op=relay.account.address.toLowerCase(),amount=14761n
  assert.equal(await owner.getChainId(),61999)
  async function final(hash,name,fail=''){
    console.log(name,hash)
    const r=await retry(()=>owner.waitForTransactionReceipt({hash,waitUntil:'finalized',fullTransaction:true,interval:4500,retries:65}))
    assert.equal(r.hash,hash);assert.equal(r.statusName,'FINALIZED')
    const reason=r.consensus_data?.leader_receipt?.[0]?.result?.payload
    console.log(name,r.statusName,r.txExecutionResultName,typeof reason==='string'?reason.slice(-550):'')
    if(fail){assert.equal(r.txExecutionResultName,'FINISHED_WITH_ERROR');assert.equal(reason,fail)}
    else assert(isSuccessful(r),name+' failed')
    return r
  }
  async function deploy(file,args=[]){
    const code=readFileSync(file),fees=await retry(()=>owner.estimateTransactionFees())
    const r=await final(await owner.deployContract({code,args,fees}),file)
    console.log('Contract',r.recipient);return r.recipient
  }
  const write=async(client,address,functionName,args=[],value=0n,fail='')=>{
    const req={address,functionName,args,value}
    const fees=await retry(()=>fail?client.estimateTransactionFees():client.estimateTransactionFeesForWrite(req))
    return final(await client.writeContract({...req,fees}),functionName,fail)
  }
  const read=(address,functionName,args=[])=>retry(()=>owner.readContract({address,functionName,args,transactionHashVariant:'latest-final'}))
  const child=async(r,error='')=>{
    assert.equal(r.triggered_transactions.length,1)
    const c=await final(r.triggered_transactions[0],'child',error)
    assert.equal(c.triggered_by,r.hash);return c.hash
  }
  const target=process.argv[3]||await deploy('contracts/give_upstream.py')
  assert.equal((await owner.getContractCode(target)).replaceAll('\r\n','\n'),readFileSync('contracts/give_upstream.py','utf8').replaceAll('\r\n','\n'))
  assert.equal((await read(target,'list_rounds')).total,0)
  const receiver=await deploy('tests/receiver.py',[target]),walletId=receiver.toLowerCase()
  const state=()=>read(target,'get_round',[1]),status=()=>read(receiver,'status'),list=()=>read(target,'list_rounds')
  await owner.request({method:'sim_fundAccount',params:[owner.account.address,Number(amount)]})
  await child(await write(owner,receiver,'start',[],amount))
  assert.equal((await state()).sponsor,walletId)
  await child(await write(owner,receiver,'authorize',[op,1]))
  assert.equal((await state()).receivers[walletId],true)
  for(let i=0;i<35&&(await state()).phase!=='ready';i++)await sleep(8000)
  await write(relay,target,'finalize',[1])
  const pay=()=>write(relay,target,'withdraw_for',[walletId,1])
  const first=await child(await pay(),'Test receiver declined transfer')
  assert.equal((await status()).balance,'0')
  const snapshot=await list();console.log('Returned',snapshot.balance,snapshot.accounted)
  assert.equal(snapshot.balance,String(amount));assert.equal(snapshot.accounted,'0')
  const reconcile=async(hash,outcome)=>{
    const r=await write(relay,target,'reconcile',[walletId,hash,1])
    const proof=returnedValue(r);assert.equal(proof.outcome,outcome);assert.equal(proof.child,hash)
    assert.deepEqual(await read(target,'get_payment_receipt',[proof.payment_id]),proof)
  }
  await reconcile(first,'ERROR')
  assert.equal((await state()).payments[walletId].status,'recoverable')
  assert.equal(BigInt((await state()).owed[walletId]),amount);assert.equal((await list()).accounted,String(amount))
  await write(owner,receiver,'allow_retry')
  const second=await child(await pay())
  await reconcile(second,'SUCCESS')
  const result=await state()
  assert.equal(result.payments[walletId].status,'delivered');assert.equal(result.payments[walletId].attempt,2)
  assert.equal(result.owed[walletId],0)
  await write(relay,target,'withdraw_for',[walletId,1],0n,'No amount due')
  assert.deepEqual(await status(),{balance:String(amount),deliveries:1,payment:'1:'+walletId+':2'})
  assert.equal((await list()).balance,'0');assert.equal((await list()).accounted,'0')
  console.log('Recovery and one delivery verified')
}
run().catch(e=>{console.error(e.message.slice(-1100));process.exitCode=1})
