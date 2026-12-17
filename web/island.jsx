import React,{useLayoutEffect,useRef} from 'react'
import {createRoot} from 'react-dom/client'
import {Player} from '@remotion/player'
import {useCurrentFrame,useVideoConfig} from 'remotion'
import * as T from 'three'

function createScene(canvas){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true,powerPreference:'low-power'})
  const scale=Math.min(1,Math.max(.5,document.querySelector('#art').clientWidth*devicePixelRatio/1080))
  renderer.setSize(Math.round(1080*scale),Math.round(900*scale),false)
  canvas.addEventListener('webglcontextlost',()=>{
    playing=false;sync();root.classList.remove('loaded');canvas.style.visibility='hidden';button.hidden=true
  })
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFShadowMap
  const scene=new T.Scene(),camera=new T.OrthographicCamera(-20.4,20.4,17,-17,1,180)
  camera.position.set(42,35,66);camera.lookAt(0,3.4,0)
  const orbit=new T.Group();scene.add(orbit);orbit.add(camera)
  const world=new T.Group();scene.add(world)
  scene.add(new T.HemisphereLight(0xfffdec,0xc5cfed,1.86))
  const sun=new T.DirectionalLight(0xfff4d4,2.45);sun.position.set(-15,28,12);scene.add(sun)
  sun.castShadow=true;sun.shadow.mapSize.set(1024,1024)
  Object.assign(sun.shadow.camera,{left:-18,right:18,top:18,bottom:-18,near:1,far:75})
  sun.shadow.normalBias=.045;sun.shadow.bias=-.0004;sun.shadow.radius=2.5
  let seed=608
  const rng=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
  const pick=colors=>colors[Math.floor(rng()*colors.length)]
  const blocks=[],geometry=new T.BoxGeometry(),material=new T.MeshLambertMaterial()
  function box(x,y,z,c,w=1,h=w,d=w){blocks.push([x,y,z,new T.Color(c).multiplyScalar(.92+rng()*.14),w,h,d])}
  const rocks=[0x454b43,0x666355,0x80644b,0x78513a,0x544b3e],soil=[0x8c512d,0xab6439,0x854728,0xca8150],grass=[0x8bc635,0x9bce40,0x7ab82f,0x71b635]
  const bark=[0x783c20,0x874622,0x6c351e,0x985327], river=[0x09bed2,0x40d3dd,0x109ac5,0x66ebee]
  const leaves=[0x176c3f,0x15813a,0x199338,0x37a52d,0x55b628,0x81c62c,0x9fd936,0xc3e84c]
  const stream=z=>Math.round(3*Math.sin(z*.34+.4)+2)
  for(let x=-9;x<=9;x++)for(let z=-8;z<=8;z++){
    const r=(x/10)**2+(z/9)**2
    if(r>1.27+rng()*.18)continue
    const depth=Math.floor(2+Math.max(0,1-r)*6+rng()*2.3)
    const wet=Math.abs(x-stream(z))<=1&&z>=-6
    const y=wet?-.25:(x<-4&&z<2||z<-4?1:0)+(r>.88&&rng()<.25?.44:0)
    box(x,y-.35,z,wet?pick(river):pick(grass),1,.72,1)
    for(let i=1;i<=depth;i++)box(x,y-i-.18,z,i==1?pick([0x58952a,0x697d28,0x8d6126]):i<4?pick(soil):pick(rocks),1,1,1)
    if(wet){if(rng()<.3)box(x,y+.03,z,0xc4ffff,.6,.04,.13);continue}
    if(rng()<.155&&r>.27){
      const h=.48+rng()*.52;box(x,y+h/2,z,0x3f8323,.09,h,.09)
      box(x,y+h,z,pick([0xffb600,0xff571b,0xfffbd7,0xfffbd7]),.31,.25,.31)
    }else if(rng()<.28)box(x,y+.075,z,pick(grass),.52,.16,.52)
  }
  const falls=[]
  for(let i=0;i<9;i++){
    const x=stream(8)-1.33+i/3,len=4+rng()*3
    box(x,-len/2-.22,8.52,pick(river),.34,len,.46+rng()*.12)
    falls.push([x,len,rng()]);box(x,-len-1,8.53,0x5cddea,.25,.38,.25)
  }
  // Rasterize tapered limbs into one grid. Each cell belongs to a single
  // piece of bark, even at forks where multiple limbs meet the trunk.
  const wood=new Map(),step=.5
  function branch(points){
    for(let i=1;i<points.length;i++){
      const [x,y,z,r]=points[i-1], [bx,by,bz,br]=points[i]
      const n=Math.ceil(Math.hypot(bx-x,by-y,bz-z)*4)
      for(let j=0;j<=n;j++){
        const t=j/n, radius=(r+(br-r)*t)/step
        const cx=(x+(bx-x)*t)/step,cy=(y+(by-y)*t)/step,cz=(z+(bz-z)*t)/step
        for(let u=Math.ceil(cx-radius);u<=cx+radius;u++)
          for(let v=Math.max(1,Math.ceil(cy-radius));v<=cy+radius;v++)
            for(let w=Math.ceil(cz-radius);w<=cz+radius;w++){
              if((u-cx)**2+(v-cy)**2+(w-cz)**2>radius**2)continue
              const key=u+','+w
              if(!wood.has(key))wood.set(key,{u,w,levels:new Set()})
              wood.get(key).levels.add(v)
            }
      }
    }
  }
  branch([[-2,0,0,1.85],[-2,3,0,1.36],[-1,5,0,1.19],[-1,8,-1,1.05],[1,11,-1,.81],[1,14,-1,.49]])
  branch([[-2,3,0,.94],[-5,5,0,.8],[-7,7,1,.69],[-7,9,1,.46]])
  branch([[-1,5,0,.96],[2,6,0,.85],[5,8,-2,.67],[7,10,-2,.45]])
  branch([[-1,6,0,.77],[-2,8,3,.64],[0,10,5,.46]])
  branch([[-1,7,0,.83],[-5,10,-3,.63],[-6,13,-2,.45]])
  for(let j=0;j<7;j++){
    const a=j*Math.PI*2/7,root=(d,y,r)=>[-2+d*Math.cos(a),y,d*Math.sin(a),r]
    branch([root(0,2.1,1.08),root(2,.81,.77),root(4.3,.12,.43)])
  }
  // Merge continuous cells vertically to give the trunk long grain.
  for(const {u,w,levels} of wood.values()){
    const sorted=[...levels].sort((a,b)=>a-b)
    for(let i=0;i<sorted.length;i++){
      const bottom=sorted[i]
      while(sorted[i+1]===sorted[i]+1)i++
      const height=(sorted[i]-bottom+1)*step
      box(u*step,(bottom-1)*step+height/2,w*step,pick(bark),step,height,step)
    }
  }
  const foliage=new Set()
  function crown(cx,cy,cz,r,h,shade=0){
    for(let x=-r;x<=r;x++)for(let z=-r;z<=r;z++){
      const d=(x/r)**2+(z/r)**2
      if(d>1+rng()*.22)continue
      const top=Math.round((1-d*.68)*h+rng()*.9),bottom=-Math.round((1-d)*h*.52+rng())
      for(let y=bottom;y<=top;y++){
        if(y!==bottom&&y<top-1&&d<.46)continue
        const color=Math.min(7,Math.max(0,Math.floor(2.7+shade+y*1.05+rng()*2-x*.24)))
        const key=[cx+x,cy+y,cz+z].join(',')
        if(foliage.has(key))continue
        foliage.add(key)
        box(cx+x,cy+y,cz+z,leaves[color])
        if(y===bottom&&d>.65&&rng()<.12)box(cx+x,cy+y-.72,cz+z,pick([0xff7514,0xff9a16,0xf36213]),.72)
      }
    }
  }
  crown(-7,8,1,4,2,-.35);crown(-6,11,-2,4,2);crown(4,8,-3,4,2);crown(7,10,-2,3,2,.2)
  crown(2,11,2,4,2,-.7);crown(-1,10,4,3,2,-.5);crown(-1,14,-1,5,2,.7)
  for(const [x,y,z] of [[-7,1,4],[-5,1,6],[7,1,4],[8,1,2],[6,2,-5],[-8,2,-2]])crown(x,y,z,1,1)
  function pine(x,y,z,s){box(x,y+s,z,0x754326,s*.55,s*2,s*.55);for(let i=0;i<4;i++)box(x,y+(1.55+i*.85)*s,z,[0x08613d,0x127744,0x2b943e,0x5cb438][i],s*(2.6-i*.61),s,s*(2.6-i*.61))}
  pine(-8,1,-3,1.18);pine(-8,0,2,.85);pine(8,0,-1,1.1);pine(7,1,-4,1.2);pine(-6,0,5,.6)
  for(const [x,y,z] of [[-12,1,4],[11,1,-6],[-9,-4,5],[10,-3,1],[-5,-7,4],[7,-6,0],[-11,6,6],[9,5,-7],[6,14,-9],[-10,12,5]]){
    box(x,y,z,pick([0x499536,0xff9b23,0x80cd53,0x68bc87]),.5+rng()*.52)
    box(x+.96,y-.8,z+.1,pick(grass),.32)
  }
  const mesh=new T.InstancedMesh(geometry,material,blocks.length),tmp=new T.Object3D()
  blocks.forEach(([x,y,z,c,w,h,d],i)=>{tmp.position.set(x,y,z);tmp.scale.set(w,h,d);tmp.updateMatrix();mesh.setMatrixAt(i,tmp.matrix);mesh.setColorAt(i,c)})
  mesh.receiveShadow=mesh.castShadow=true;world.add(mesh)
  const floaters=[]
  function cubeSign(x,y,z,sign,color,s){
    const tile=document.createElement('canvas');tile.width=tile.height=256
    const ctx=tile.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,256,256)
    ctx.font='bold '+(sign.length===3?106:130)+'px monospace';ctx.textBaseline='middle';ctx.textAlign='center';ctx.fillStyle='#ffffff';ctx.fillText(sign,128,122)
    const map=new T.CanvasTexture(tile);map.colorSpace=T.SRGBColorSpace
    const plain=new T.MeshLambertMaterial({color}),face=new T.MeshLambertMaterial({map})
    const node=new T.Mesh(geometry,[plain,plain,plain,plain,face,plain]);node.position.set(x,y,z);node.scale.setScalar(s);node.rotation.y=.16
    floaters.push({node,y});world.add(node)
  }
  cubeSign(-13,5,6,'</>','#0a825b',3.4);cubeSign(10,6.8,-10,'{ }','#ff8322',3.05)
  const droplets=falls.map(([x,len,offset])=>{
    const node=new T.Mesh(geometry,new T.MeshBasicMaterial({color:0xc7ffff}));node.scale.set(.16,.54,.12);node.position.set(x,-len*offset,8.87);world.add(node);return {node,offset,len}
  })
  renderer.shadowMap.autoUpdate=false
  renderer.shadowMap.needsUpdate=true
  let pointer=0,turn=0
  const area=document.querySelector('#art')
  area.onpointermove=e=>{const rect=area.getBoundingClientRect();pointer=((e.clientX-rect.left)/rect.width-.5)*.36}
  area.onpointerleave=()=>{pointer=0}
  function render(t){
    turn+=(pointer-turn)*.09
    const angle=t*Math.PI*2
    // Move the view so the island and its cached shadow map stay aligned.
    orbit.rotation.y=-Math.sin(angle)*.14-turn
    orbit.position.y=-.3*Math.sin(angle*2)
    floaters.forEach(({node,y},i)=>{node.position.y=y+.6*Math.sin(angle*2+3*i);node.rotation.y=.11+Math.sin(angle+i*2)*.26})
    for(const {node,offset,len} of droplets){const f=(t*11+offset)%1;node.position.y=-.32-len*f*f;node.scale.y=.12+f*.65}
    renderer.render(scene,camera)
    if(!renderer.getContext().isContextLost())root.classList.add('loaded')
  }
  return {render,dispose(){renderer.dispose();geometry.dispose();material.dispose();mesh.dispose()}}
}

const root=document.querySelector('#tree'),button=document.querySelector('#motion')
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
const player=React.createRef()
let playing=!reduced.matches, visible=true
function sync(){
  if(playing&&visible&&!document.hidden&&!document.querySelector('dialog').open)player.current?.play();else player.current?.pause()
  button.setAttribute('aria-label',button.title=playing?'Pause animation':'Play animation')
  button.querySelector('path').setAttribute('d',playing?'M8 5v14m8-14v14':'M7 4v16l12-8Z')
}
function Island(){
  const canvas=useRef(null),scene=useRef(null),frame=useCurrentFrame(),{durationInFrames}=useVideoConfig()
  useLayoutEffect(()=>{
    scene.current=createScene(canvas.current)
    requestAnimationFrame(sync)
    return ()=>scene.current.dispose()
  },[])
  useLayoutEffect(()=>{scene.current.render(frame/durationInFrames)},[frame,durationInFrames])
  return <canvas ref={canvas} aria-hidden="true"/>
}
if(document.createElement('canvas').getContext('webgl2')){
  createRoot(root).render(<Player ref={player} component={Island} compositionWidth={1080} compositionHeight={900}
    autoPlay={!reduced.matches} durationInFrames={240} fps={24} loop numberOfSharedAudioTags={0} initiallyMuted controls={false} clickToPlay={false} doubleClickToFullscreen={false} style={{width:'100%',height:'100%'}}/>)
  button.onclick=()=>{playing=!playing;sync()}
  reduced.onchange=()=>{playing=!reduced.matches;sync()}
  document.addEventListener('visibilitychange',sync)
  new MutationObserver(sync).observe(document.querySelector('dialog'),{attributes:true,attributeFilter:['open']})
  new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;sync()}).observe(root)
}else button.hidden=true
