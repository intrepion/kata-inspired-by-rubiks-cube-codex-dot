const {test}=require('node:test');
const {readFileSync}=require('node:fs');
const {runInNewContext}=require('node:vm');
const assert=require('node:assert/strict');
const cube=require('../../model.js');
const Session=require('../../session.js');

test('legality rejects malformed or physically impossible cubie records',()=>{
  const cases=[
    ['missing piece',s=>s.pop()],
    ['duplicate identity',s=>{s[1].id=s[0].id;}],
    ['duplicate location',s=>{s[1].p=[...s[0].p];}],
    ['unknown identity',s=>{s[0].id='unknown';}],
    ['incomplete location',s=>{s[0].p.pop();}],
    ['out-of-range location',s=>{s[0].p[0]=2;}],
    ['core occupied',s=>{s[0].p=[0,0,0];}],
    ['missing sticker',s=>{s[0].stickers.pop();}],
    ['wrong sticker color',s=>{s[0].stickers[0].face='U';}],
    ['two stickers share a normal',s=>{s[0].stickers[1].n=[...s[0].stickers[0].n];}],
    ['diagonal sticker normal',s=>{s[0].stickers[0].n=[1,1,0];}],
    ['sticker faces inwards',s=>{s[0].stickers[0].n=s[0].stickers[0].n.map(n=>-n);}],
    ['centers swapped',s=>{
      const r=s.find(c=>c.id==='1,0,0'),l=s.find(c=>c.id==='-1,0,0');
      [r.p,l.p]=[l.p,r.p];
      [r.stickers[0].n,l.stickers[0].n]=[l.stickers[0].n,r.stickers[0].n];
    }],
    ['malformed input',s=>{s[0]=null;}],
  ];
  for(const [label,mutate] of cases){
    const state=cube.solved();
    mutate(state);
    assert.equal(cube.legality(state),false,label);
  }
  assert.equal(cube.legality(cube.solved()),true);
});

test('invalid session input and a full undo queue do not change the puzzle',()=>{
  const session=new Session();
  assert.throws(()=>session.enqueue(null),{message:'Invalid face turn: null'});
  assert.deepEqual(session.queue,[]);
  for(let n=0;n<128;n++) assert.equal(session.enqueue('R'),true);
  assert.equal(session.undo(),false);
  assert.equal(session.queue.length,128);
  assert.equal(session.moves,0);
  assert.equal(cube.isSolved(session.state),true);
  assert.equal(session.active,null);
});

test('classic browser scripts publish the model and session globals',()=>{
  const path=require('node:path');
  const root=path.resolve(__dirname,'../..');
  const context={};
  for(const stem of ['model','session']){
    let script;
    if(process.env.CUBE_COVERAGE_DIR){
      const {stripTypeScriptTypes}=require('node:module');
      const {createInstrumenter}=require('../../tools/coverage/node_modules/istanbul-lib-instrument');
      const file=stem+'.ts';
      const instrument=createInstrumenter({esModules:false,parserPlugins:['typescript'],compact:false,
        coverageGlobalScope:'globalThis',coverageGlobalScopeFunc:false});
      script=stripTypeScriptTypes(instrument.instrumentSync(readFileSync(path.join(root,file),'utf8'),file));
    }else{
      script=readFileSync(path.join(root,stem+'.js'),'utf8');
    }
    runInNewContext(script,context,{timeout:1000});
  }
  const session=new context.CubeSession();
  assert.ok(context.Cube.isSolved(session.state));
  assert.equal(session.enqueue('F2'),true);
  session.tick(10);session.tick(410);
  assert.equal(session.moves,1);
  assert.ok(context.Cube.legality(session.state));
  assert.ok(!context.Cube.isSolved(session.state));
  if(context.__coverage__){
    const {createCoverageMap}=require('../../tools/coverage/node_modules/istanbul-lib-coverage');
    const map=createCoverageMap(globalThis.__coverage__??{});
    map.merge(context.__coverage__);
    const merged=map.toJSON();
    for(const name of Object.keys(context.__coverage__)){
      // Existing module counters close over the original objects, so keep them live.
      const original=globalThis.__coverage__[name];
      if(original)for(const field of ['s','b','f']) Object.assign(original[field],merged[name][field]);
      else globalThis.__coverage__[name]=merged[name];
    }
  }
});

test('camera shortcuts leave turns unchanged and a canceled pointer cannot become a tap',()=>{
  const nodes=new Map(), keys=new Map(), frames=[], modifiers=[];
  let draws=0;
  const noop=()=>{};
  const ctx=new Proxy({clearRect(){draws++;},createRadialGradient:()=>({addColorStop:noop})},{
    get:(target,key)=>target[key]??noop,
  });
  class Element {
    constructor(tagName='DIV'){
      this.tagName=tagName;
      this.children=[];
      this.dataset={};
      this.events=new Map();
      this.style={setProperty:noop};
    }
    append(...children){
      for(const node of children){
        this.children.push(node);
        if(node.id) nodes.set(node.id,node);
      }
    }
    replaceChildren(){this.children=[];}
    addEventListener(name,handler){this.events.set(name,handler);}
    getBoundingClientRect(){return {width:800,height:500,left:0,right:800,top:0,bottom:500};}
    getContext(){return ctx;}
    setAttribute(key,value){(this.attrs??={})[key]=value;}
    querySelector(){return this.label??={};}
    showModal(){this.open=true;}
    close(){this.open=false;}
    setPointerCapture(){}
    focus(){}
  }
  const el=id=>{
    if(!nodes.has(id)) nodes.set(id,new Element());
    return nodes.get(id);
  };
  for(const mod of ['', "'", '2', 'bad']){
    modifiers.push(Object.assign(new Element('BUTTON'),{dataset:{mod}}));
  }
  const document={
    getElementById:el,
    createElement:tag=>new Element(tag.toUpperCase()),
    querySelectorAll:selector=>selector==='[data-mod]'?modifiers:selector==='[data-face]'?el('face-controls').children:[],
    addEventListener:(name,handler)=>keys.set(name,handler),
  };
  const win={Cube:cube,CubeSession:Session};
  const app=require.resolve('../../game.js');
  const media={matches:false,addEventListener(_,handler){this.change=handler;}};
  const owned={document,window:win,Element,HTMLInputElement:Element,devicePixelRatio:0,
    matchMedia:()=>media,requestAnimationFrame:fn=>frames.push(fn)};
  const before=Object.fromEntries(Object.keys(owned).map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  try {
    Object.assign(globalThis,owned);
    delete require.cache[app];
    const getElementById=document.getElementById;
    document.getElementById=()=>null;
    assert.throws(()=>require(app),/Missing cube element: cube/);
    document.getElementById=getElementById;
    const canvas=el('cube'),getContext=canvas.getContext;
    canvas.getContext=()=>null;
    assert.throws(()=>require(app),/2D canvas unavailable/);
    canvas.getContext=getContext;
    delete require.cache[app];
    require(app);
    const snap=()=>win.chromatic.snapshot(),frame=t=>frames.shift()(t);
    assert.equal(snap().bounds,null);
    frame(10);
    assert.ok(snap().bounds);
    const rendered=draws;frame(11);assert.equal(draws,rendered,'idle frames reuse the drawing');
    const home=snap().view;
    const press=(key,extra={})=>{
      let prevented=false;
      keys.get('keydown')({key,preventDefault(){prevented=true;},...extra});
      return prevented;
    };
    assert.equal(press('ArrowLeft'),true);
    assert.equal(press('ArrowUp'),true);
    assert.notDeepEqual(snap().view,home);
    assert.equal(press('Home'),true);
    assert.deepEqual(snap().view,home);
    assert.equal(press('R',{target:new Element('INPUT')}),false);
    assert.equal(press('F',{ctrlKey:true}),false);
    assert.equal(snap().queued,0);
    const stage=el('stage');
    const pointer={button:0,isPrimary:true,pointerId:1,clientX:400,clientY:230};
    stage.events.get('pointerdown')(pointer);
    stage.events.get('pointercancel')(pointer);
    stage.events.get('pointerup')(pointer);
    assert.equal(snap().queued,0);
    assert.ok(snap().solved);
    const dialog=el('help-dialog');
    el('help').onclick();
    dialog.events.get('click')({target:dialog,clientX:400,clientY:250});
    assert.equal(dialog.open,true);
    dialog.events.get('click')({target:dialog,clientX:801,clientY:250});
    assert.equal(dialog.open,false);

    // The face center is projected using the normal home camera and canvas dimensions.
    const x=400-Math.sin(.57)*1.5*85,y=230+Math.cos(.57)*Math.sin(.48)*1.5*85;
    const center={...pointer,clientX:x,clientY:y};
    const emit=(type,event)=>stage.events.get(type)(event);
    emit('pointerdown',{...center,button:2});emit('pointerup',center);
    emit('pointermove',center);
    assert.equal(snap().queued,0);
    emit('pointerdown',{...center,isPrimary:false});emit('pointerup',center);
    assert.equal(snap().queued,0);
    emit('pointerdown',center);
    emit('pointermove',{...center,pointerId:2,clientX:x+50});
    emit('pointermove',{...center,clientX:x+1});
    emit('pointerup',{...center,shiftKey:true});
    assert.deepEqual(snap().view,home);
    frame(12);frame(100);assert.equal(snap().active,"F'");
    media.matches=true;media.change();frame(101);assert.deepEqual(snap().history,["F'"]);
    assert.equal(press('z',{repeat:true}),true);
    assert.equal(snap().queued,0,'held undo is ignored');

    el('reset').onclick();frame(102);
    const miss={...pointer,clientX:5,clientY:5};
    emit('pointerdown',miss);emit('pointerup',miss);
    assert.equal(snap().queued,0);
    const button=el('face-controls').children.find(b=>b.dataset.face==='R');
    modifiers[2].events.get('click')();assert.match(button.attrs['aria-label'],/double/);
    modifiers[3].events.get('click')();assert.match(button.attrs['aria-label'],/double/);
    button.events.get('click')();frame(103);frame(104);
    assert.deepEqual(snap().history,['R2']);
    modifiers[0].events.get('click')();assert.match(button.attrs['aria-label'],/clockwise/);
    press('u');press('b');
    assert.equal(el('queue').textContent,'2 TURNS QUEUED');
    for(let n=0;n<140;n++)press('R');
    assert.equal(snap().queued,128);
    assert.match(el('status').textContent,/queue full/i);
    media.matches=false;media.change();
    el('reset').onclick();
    press('r');frame(106);frame(108);assert.equal(snap().active,'R');
    frame(300);assert.deepEqual(snap().history,['R']);
    el('help').onclick();
    dialog.events.get('click')({target:button,clientX:801,clientY:250});
    assert.equal(dialog.open,true,'an interior child click is not a backdrop click');
    el('close-help').onclick();
    assert.equal(dialog.open,false);
  } finally {
    delete require.cache[app];
    for(const [key,descriptor] of Object.entries(before)){
      if(descriptor) Object.defineProperty(globalThis,key,descriptor);
      else delete globalThis[key];
    }
  }
});
