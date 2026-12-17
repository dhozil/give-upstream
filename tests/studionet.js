// Explicit opt-in. Keys only live in this process. This publishes test transactions.
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { createClient, createAccount, isSuccessful } from 'genlayer-js'
import { studionet } from 'genlayer-js/chains'
import { setTimeout as delay } from 'node:timers/promises'

import {network,archive as canonical,receiptState,returnedValue,checkInputs,checkTransfer} from '../web/network.js'

// Retry reads and fee estimation only. Never automatically resubmit a signed transaction.
async function retryRead(fn) {
  for(let i=0;;i++){
    try { return await fn() } catch(error) {
      if(i>=4)throw error
      await delay(5000*(i+1))
    }
  }
}
const lib = 'is-unicode-supported', app = 'sindresorhus/log-symbols'
const commit = 'aab590f8cb4b895b39f3d6d97d458daa6a8fc9ae'
const openArgs = [{[lib]:'sindresorhus/'+lib},{[app]:commit},0,0,[]]
const previewArgs = [lib,app,'symbols.js',9]
const value = 12345n

function verifyPreview(receipt,expected) {
  checkInputs(receipt,{op:'preview_claim',args:previewArgs})
  const p=returnedValue(receipt)
  const base='https://raw.githubusercontent.com/'+app+'/'+commit+'/'
  assert.deepEqual([p.package,p.app,p.path,p.line],previewArgs)
  assert.equal(p.commit,commit)
  assert.equal(p.source_url,base+'symbols.js')
  assert.equal(p.manifest_url,base+'package.json')
  assert.equal(p.quote,'const _isUnicodeSupported = isUnicodeSupported();')
  assert.equal(p.source_hash,'b3f24ff1fdfc92047f000f0f7c099d53aebfc5721e7b6cf312bd443dbc518fee')
  assert.equal(p.manifest_hash,'237a95ac1a6c8cf85ce40d38001c3552e4d3b8bae1ffd073593b4bc0bbc0542e')
  console.log('Preview',p.verdict,p.points,p.checks)
  assert.equal(p.verdict,expected)
  assert.equal(p.points,Number(expected==='integrated'))
  assert.deepEqual(p.checks,{dependency_declared:true,import_verified:true,functional_usage:true,
    production_context:expected==='integrated',example_only:false,evidence_consistent:true})
}

// Historical receipts have fixed expected results. Replay never creates or funds accounts.
async function verifyPublished(){
  const reader=createClient({chain:studionet})
  assert.equal(await reader.getChainId(),61999)
  const owner='0xb2463078fec9d68219afdbcdb6a7035b8671d3db', operator='0xd05119abef3721122f9eb540123ba506c01667a8'
  const calls=[
    ['deploy',owner,[],'0xfcf6f76e208fcd8f0a08d2443ad4375fd5f3ce667b470123c215c151158b8583'],
    ['open_round',owner,[...openArgs,'Terminal utilities'],'0x06e99eeeabcd4aa6df31f78c39cdda17f3e68562bec30bc875f3656b62fd4bc4'],
    ['set_relayer',owner,[operator],'0x700322834002a7e41633fbf654f0b19a6512b2a1f4bcf24c73edf415faeb8700'],
    ['preview_claim',operator,previewArgs,'0x2002ca02a18f79d4851f80ce3f08feb11621e8b7dbe43f7748196041781807f7'],
    ['finalize',operator,[],'0xe217ebad1b5e5f0dd2d12e2e89b7900dbe8c606640df9c3c5747a725a70ed9c7'],
    ['withdraw_for',operator,[owner],'0xaf13a9c34945247a5baabc4f5dc7e0707c9b00a074319474ab4ebc507b02babf'],
    ['acknowledge',owner,[1],'0x175904aef7163b1be6cb28f6da8538ccc77faee3c3f9c027afcf9c661b82dd4d']
  ]
  const app=network(true)
  const state=await retryRead(()=>app.read(1))
  const list=await retryRead(()=>app.list())
  assert.equal(BigInt(list.accounted),BigInt(list.balance))
  assert.equal(state.round_id,1)
  assert.equal(state.title,'Terminal utilities')
  assert.equal(state.sponsor,owner)
  assert.equal(state.relayers[owner],operator)
  assert.equal(state.phase,'settled')
  assert.deepEqual(state.claims,[])
  assert.deepEqual(state.payees,{})
  assert.equal(BigInt(state.pool),value)
  assert.equal(BigInt(state.allocation.refund),value)
  assert.equal(BigInt(state.owed[owner]),0n)
  assert.equal(BigInt(state.reserved),value)
  assert.equal(state.payments[owner].status,'acknowledged')
  assert.equal(state.payments[owner].attempt,1)
  assert.equal(state.payments[owner].amount,String(value))
  for(const [op,wallet,args,hash] of calls){
    const r=await retryRead(()=>reader.getTransaction({hash}))
    assert.equal(receiptState(r,{hash,wallet,address:canonical}),'finalized')
    if(op!=='deploy')checkInputs(r,{op,args})
    if(op==='open_round'){
      assert.equal(BigInt(r.value),value)
      assert.equal(returnedValue(r),state.round_id)
    }
    if(op==='preview_claim')verifyPreview(r,'integrated')
    if(op==='finalize')assert.deepEqual(returnedValue(r),state.allocation)
    if(op==='withdraw_for'){
      assert.equal(returnedValue(r),state.payments[owner].attempt)
      checkTransfer(r,owner,String(value))
    }
    console.log(op,r.statusName,r.txExecutionResultName,hash)
  }
  console.log('Read-only checks passed for round 1',canonical)
  await verifyMaintainer(reader,app)
}

async function verifyMaintainer(reader, app) {
  const sponsor='0x8f0ca59e5cc812b9708a039cc2c92e160a88ecdc'
  const maintainer='0xe2d3d7ab798abb5a5dd42756be418a47586fff3d'
  const reviewer='0x719d6edac4bc85c1240d03d03bba375aa8bd7db4'
  const pkg='polymer-dhozil',repo='dhozil/give-upstream-e2e',sha='1138de5c1ff376e4c80db00c63dc41afec1436d5'
  const terms=[{[pkg]:'dhozil/polymer-dhozil'},{[repo]:sha},0,0,[],'Polymer profile reader | Integration test']
  const calls=[
    ['open_round',sponsor,terms,'0x0d5501f40bb32174fcce1775dd84d501e9b73bc4b07462510f0ad9b84849bdc0'],
    ['register',maintainer,[pkg,2],'0x26fdfbb0b7631f3a412b59a6d036096e32b9fc647282cca7ec18adee312b754c'],
    ['submit',maintainer,[pkg,repo,'profile.js',5,2],'0xe0dd51b48228d5a652bd69c735491276fcff0ab2d1e4c94026bb2c97bc63add1'],
    ['challenge',reviewer,[pkg,repo,'profile.test.js',2],'0x847e9966f503ff9ea5ea62f21bbd7ad191932a4958a3aae628ffd730e2dc20a8'],
    ['finalize',reviewer,[2],'0xbdae25304c97b0e1d6d28dfed5e0fc3b72aba548256beb07d871e23aacaa6c15'],
    ['set_relayer',maintainer,[reviewer,2],'0xe8861e147ad353d3c2c49af10b3e63d6c80ec1e550b64ae18e1de39032c58a83'],
    ['withdraw_for',reviewer,[maintainer,2],'0x06b5742cce479484a3742a55f8596e55143da5b370067e12f818d5a8bba3e7ea'],
    ['acknowledge',maintainer,[1,2],'0xa048052817e5590b338d4bc75afb75bd55f1461df6b9e02a492434b95b253f37'],
    ['withdraw_for',reviewer,[maintainer,2],'0xddf8b61ae0626782fdc7868eb64d0663b877788d92c0489508edbef1d3f85b28',true]
  ]
  const state=await retryRead(()=>app.read(2))
  assert.equal(state.sponsor,sponsor)
  assert.equal(state.phase,'settled')
  assert.equal(state.payees[pkg],maintainer)
  assert.equal(state.identities[pkg].marker_hash,'c8779703dd42ca9a8063aede56eeb7d10e30729f173226bc52f0d17301a9a49e')
  assert.equal(state.identities[pkg].registry_hash,'98d091908697f5158c1cbe2a76c6808e9946c8b2ef0e7b73e22ef37fa6a9000f')
  assert.equal(state.relayers[maintainer],reviewer)
  assert.equal(state.claims.length,1)
  assert.equal(state.claims[0].revision,2)
  assert.equal(state.claims[0].challenge,'')
  assert.deepEqual(state.allocation,{points:{[pkg]:1},amounts:{[pkg]:38171},refund:0})
  assert.equal(state.payments[maintainer].status,'acknowledged')
  assert.equal(state.payments[maintainer].attempt,1)
  assert.equal(state.payments[maintainer].amount,'38171')
  assert.equal(BigInt(state.owed[maintainer]),0n)
  for(const [op,wallet,args,hash,rejected] of calls){
    const r=await retryRead(()=>reader.getTransaction({hash}))
    assert.equal(r.statusName,'FINALIZED')
    assert.equal(receiptState(r,{hash,wallet,address:canonical}),rejected?'failed':'finalized')
    checkInputs(r,{op,args})
    if(rejected){
      assert.equal(r.txExecutionResultName,'FINISHED_WITH_ERROR')
      assert.equal(r.consensus_data.leader_receipt[0].result.payload,'No amount due')
      assert.equal(r.messages?.length??0,0)
    }else if(op==='open_round'){
      assert.equal(BigInt(r.value),38171n)
      assert.equal(returnedValue(r),2)
    }else if(op==='submit'||op==='challenge'){
      const {evidence:p,record}=await retryRead(()=>app.consensus(hash))
      assert.equal(record.revision,op==='submit'?1:2)
      assert.equal(p.source_hash,'47b8088000c14c72b80f9728c2f9b593aa85cb350fa83bd0656005eb5978677e')
      assert.equal(p.manifest_hash,'c2ac97d0360fd98628f150778cd7abc7eb4d777afc2a61f3fdbcf449914a209a')
      assert.equal(p.verdict,'integrated')
      assert.equal(p.points,1)
      assert.equal(p.quote,'return Object.keys(config.deploy).sort()')
      assert.equal(p.contexts.length,op==='submit'?0:1)
      if(op==='challenge')assert.equal(p.contexts[0].fingerprint,'21fa4a0625b7463bb2a7a7b74f8d4cf1de65953d395a50707e1bee262c63544b')
    }else if(op==='finalize')assert.deepEqual(returnedValue(r),state.allocation)
    else if(op==='withdraw_for'){
      checkTransfer(r,maintainer,'38171')
      assert.equal(returnedValue(r),1)
    }
    console.log(op,r.statusName,r.txExecutionResultName,hash)
  }
  console.log('Round 2 maintainer payout and duplicate rejection verified')
}

async function run() {
  if(process.argv[2]==='--verify')return verifyPublished()
  assert(process.argv.includes('--deploy-test'), 'Pass --deploy-test to publish on StudioNet')
  const wallet = () => createClient({ chain: studionet, account: createAccount() })
  const sponsor = wallet(), reviewer = wallet(), owner = sponsor.account.address.toLowerCase()
  assert.equal(await sponsor.getChainId(), 61999)
  const code = readFileSync('contracts/give_upstream.py')
  async function receipt(client, name, hash) {
    console.log(name, hash)
    const r = await retryRead(()=>client.waitForTransactionReceipt({ hash, waitUntil:'finalized', fullTransaction:true, interval:4500, retries:60 }))
    console.log(r.statusName, r.txExecutionResultName, r.to_address, r.recipient, r.hash, r.txId)
    assert.equal((r.hash || r.txId)?.toLowerCase(), hash.toLowerCase())
    assert.equal(r.statusName, 'FINALIZED')
    if (!isSuccessful(r)) console.log(String(r.consensus_data?.leader_receipt?.[0]?.result || r.resultName).slice(-500))
    assert(isSuccessful(r), name + ' execution failed')
    return r
  }
  console.log('Sponsor', owner, 'reviewer', reviewer.account.address)
  await sponsor.request({method:'sim_fundAccount', params:[owner, Number(value)]})
  const deployment = await receipt(sponsor, 'deploy', await sponsor.deployContract({code,args:[],fees:await sponsor.estimateTransactionFees()}))
  const address = deployment.recipient || deployment.to_address || deployment.data?.contract_address
  console.log('Contract', address)
  assert.match(address, /^0x[0-9a-f]{40}$/i)
  const read = (functionName='get_round') => retryRead(()=>sponsor.readContract({address, functionName, args:[],transactionHashVariant:'latest-final'}))
  const write = async (client,functionName,args=[],amount=0n) => receipt(client,functionName,
    await client.writeContract({address,functionName,args,value:amount,fees:await retryRead(()=>client.estimateTransactionFeesForWrite({address,functionName,args,value:amount}))}))
  assert.equal((await read('list_rounds')).total,0)
  const opened=await write(sponsor,'open_round',[...openArgs,'Terminal utilities'],value)
  assert.equal(returnedValue(opened),1)
  const state = await read()
  assert.equal(state.sponsor,owner)
  assert.equal(state.title,'Terminal utilities')
  const authorization = write(sponsor,'set_relayer',[reviewer.account.address.toLowerCase()]).catch(e=>e)
  console.log('Round',state.phase,state.settle_at,state.pool)
  assert.equal(BigInt(state.pool),value)
  let previewError
  try {
    const result = await write(reviewer,'preview_claim',previewArgs)
    assert.equal((await read()).claims.length,0)
    verifyPreview(result,'integrated')
  } catch (e) { previewError=e; console.log('Preview failed',e.message.slice(-400)) }
  const authorized=await authorization
  if(authorized instanceof Error)throw authorized
  assert.equal((await read()).relayers[owner],reviewer.account.address.toLowerCase())
  for(let i=0;i<55 && (await read()).phase !== 'ready';i++) await delay(12000)
  assert.equal((await read()).phase,'ready')
  await write(reviewer,'finalize')
  assert.equal(BigInt((await read()).owed[owner]),value)
  const balance = () => retryRead(()=>sponsor.getBalance({address:owner}))
  const before = await balance()
  console.log('Balances before',before,await read('get_balance'))
  const paid=await write(reviewer,'withdraw_for',[owner])
  assert.equal(paid.messages.length,1)
  assert.equal(paid.messages[0].recipient.toLowerCase(),owner)
  assert.equal(BigInt(paid.messages[0].value),value)
  // Finalized receipts and wallet RPC balance snapshots can arrive at different times.
  let after = await balance()
  for(let i=0;i<18 && after===before;i++){
    await delay(5000)
    after=await balance()
  }
  const remaining = await read('get_balance')
  console.log('Balances after',after,remaining)
  assert.equal((await read()).payments[owner].status,'pending')
  assert.equal(after-before,value)
  assert.equal(BigInt(remaining),0n)
  await write(sponsor,'acknowledge',[1])
  assert.equal((await read()).payments[owner].status,'acknowledged')
  console.log('Refund reconciled')
  if(previewError) throw previewError
}
run().catch(e=>{console.error(e.message.slice(-650));process.exitCode=1})
