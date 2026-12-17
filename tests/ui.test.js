import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'

// Exercise the real handlers with inert DOM nodes and no wallet signing.
function app(net,{reducedMotion=false}={}){
  const nodes=new Map(),handlers={}
  const node=key=>{
    if(!nodes.has(key)){
      const classes=new Set(),attributes={}
      nodes.set(key,{children:[],dataset:{},classList:{toggle(name,force){const next=force??!classes.has(name);if(next)classes.add(name);else classes.delete(name);return next},contains:name=>classes.has(name),add:name=>classes.add(name),remove:name=>classes.delete(name)},attributes,setAttribute(name,value){attributes[name]=value},querySelector:selector=>node(key+selector),innerHTML:'',textContent:'',disabled:false,title:''})
    }
    return nodes.get(key)
  }
  const dialog=node('dialog')
  dialog.open=false
  dialog.showModal=()=>{dialog.open=true}
  dialog.close=()=>{dialog.open=false}
  const context=vm.createContext({
    document:{querySelector:node,querySelectorAll:()=>[],addEventListener:(name,fn)=>{handlers[name]=fn}},
    window:{addEventListener(){},dispatchEvent(){}},history:{},location:{hash:'#home'},
    matchMedia:()=>({matches:reducedMotion,addEventListener(){}}),
    setInterval(){},setTimeout(){},clearTimeout(){},Event,console,
    network:()=>net,canonical:'0xcontract'
  })
  const source=readFileSync('web/app.js','utf8').trimEnd()
  vm.runInContext(source.slice(source.indexOf('const $='),source.lastIndexOf('route()')),context)
  return {context,dialog,node,click:action=>handlers.click({target:{closest:()=>({dataset:{do:action}})}})}
}

test('CSS island fallback animates without WebGL and the control pauses it',()=>{
  const ui=app({}, {reducedMotion:true})
  ui.node('#tree').classList.add('fallback-motion')
  assert.equal(ui.node('#tree').classList.contains('paused'),true)
  assert.equal(ui.node('#tree').classList.contains('motion-opt-in'),false)
  ui.click('motion')
  assert.equal(ui.node('#tree').classList.contains('paused'),false)
  assert.equal(ui.node('#tree').classList.contains('motion-opt-in'),true)
  assert.equal(ui.node('#motion').attributes['aria-label'],'Pause animation')
  ui.click('motion')
  assert.equal(ui.node('#tree').classList.contains('paused'),true)
  assert.equal(ui.node('#tree').classList.contains('motion-opt-in'),false)
  assert.equal(ui.node('#motion').attributes['aria-label'],'Play animation')
  const css=readFileSync('web/style.css','utf8')
  assert.match(css,/#tree\.fallback-motion:not\(\.webgl\)\{animation:island-drift/)
  assert.match(css,/#tree\.fallback-motion\.motion-opt-in:not\(\.webgl\)\{animation: island-drift/)
  assert.match(css,/@keyframes island-drift/)
  assert.match(css,/@media\(prefers-reduced-motion:reduce\)\{#tree\.fallback-motion:not\(\.motion-opt-in\)\{animation:none\}\}/)
})

test('CSS island fallback starts gently and the control pauses and resumes it',()=>{
  const ui=app({})
  ui.node('#tree').classList.add('fallback-motion')
  assert.equal(ui.node('#tree').classList.contains('paused'),false)
  ui.click('motion')
  assert.equal(ui.node('#tree').classList.contains('paused'),true)
  assert.equal(ui.node('#motion').attributes['aria-label'],'Play animation')
  ui.click('motion')
  assert.equal(ui.node('#tree').classList.contains('paused'),false)
  assert.equal(ui.node('#motion').attributes['aria-label'],'Pause animation')
})

test('late contract reads cannot unlock a newer wallet request',async()=>{
  let finishRead,finishConnect
  const reading=new Promise(resolve=>{finishRead=resolve})
  const connecting=new Promise(resolve=>{finishConnect=resolve})
  const ui=app({list:()=>reading,connect:()=>connecting,jobs:()=>[]})
  const first=ui.click('contract')
  ui.dialog.close()
  vm.runInContext('choices=[[{},"Test wallet"]]',ui.context)
  const second=ui.click('connect/0')
  try{
    assert.equal(vm.runInContext('busy',ui.context),true)
    finishRead({balance:'0',accounted:'0'})
    await first
    assert.equal(vm.runInContext('busy',ui.context),true)
  }finally{
    finishConnect('0x'+'a'.repeat(40))
    await second
  }
  assert.equal(vm.runInContext('busy',ui.context),false)
})

test('invalid or reused evidence is rejected before requesting wallet actions',()=>{
  const ui=app({})
  const check=(path,source,excluded=[])=>{
    ui.context.input={path,source,excluded}
    return vm.runInContext('evidencePath(input.path,input.source,input.excluded)',ui.context)
  }
  assert.equal(check(' src/Main.tsx ',true),'src/Main.tsx')
  assert.equal(check('docs/README.md',false),'docs/README.md')
  for(const path of ['../main.js','/main.js','src//main.js','src/main.js?raw=1','src/é.js'])assert.throws(()=>check(path,true))
  assert.throws(()=>check('README.md',true),/source file/)
  assert.throws(()=>check('main.js',false,['main.js']),/different evidence/)
})

test('round buttons follow the phase, maintainer and payout permissions',()=>{
  const ui=app({}),maintainer='0xmaintainer',sponsor='0xsponsor'
  const state={round_id:1,title:'Audit round',sponsor,pool:40,phase:'open',
    close_at:'2026-12-17T00:00:00',respond_at:'2026-12-18T00:00:00',settle_at:'2026-12-19T00:00:00',
    config:{libraries:{ky:'sindresorhus/ky'},apps:{'org/app':'a'.repeat(40)},lock_apps:[]},
    payees:{ky:maintainer},claims:[{package:'ky',app:'org/app',verdict:'integrated',revision:1,points:1,challenge:'',response:''}],
    allocation:{points:{ky:1},amounts:{ky:40},refund:0},owed:{[maintainer]:40},payments:{},relayers:{},receivers:{},reserved:0,unallocated:0}
  ui.context.fixture=state
  const buttons=(phase,wallet,tab='claims')=>{
    state.phase=phase
    ui.context.viewer=wallet;ui.context.routeHash='#round/1/'+tab
    vm.runInContext('state=fixture;wallet=viewer;location.hash=routeHash;renderDetail()',ui.context)
    return [...ui.node('#detail').innerHTML.matchAll(/data-do="([^" ]+)"/g)].map(m=>m[1])
  }
  assert(buttons('open',maintainer).includes('submit'))
  assert(!buttons('open',sponsor).includes('submit'))
  assert(buttons('review',sponsor).includes('challenge/0'))
  assert(!buttons('review',maintainer).includes('challenge/0'))
  state.claims[0].challenge='test.js'
  assert(buttons('response',maintainer).includes('respond/0'))
  assert(!buttons('response',sponsor).includes('respond/0'))
  assert(buttons('ready',sponsor).includes('finalize'))
  assert(!buttons('settled',sponsor).includes('finalize'))
  assert(buttons('settled',maintainer,'payouts').includes('withdraw'))
  assert(!buttons('settled',sponsor,'payouts').includes('withdraw'))
  state.relayers[maintainer]=sponsor
  assert(buttons('settled',sponsor,'payouts').includes('withdraw_for/'+maintainer))
  state.owed[maintainer]=0
  state.reserved=40
  state.payments[maintainer]={route:'contract',status:'delivered',attempt:1,amount:'40'}
  assert(!buttons('settled',maintainer,'payouts').includes('withdraw'))
})
