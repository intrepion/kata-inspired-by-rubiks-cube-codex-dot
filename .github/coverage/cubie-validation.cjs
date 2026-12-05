const {test}=require('node:test');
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

test('camera shortcuts leave turns unchanged and a canceled pointer cannot become a tap',()=>{
  const nodes=new Map(), keys=new Map(), frames=[];
  const noop=()=>{};
  const ctx=new Proxy({createRadialGradient:()=>({addColorStop:noop})},{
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
    setAttribute(){}
    showModal(){this.open=true;}
    close(){this.open=false;}
    setPointerCapture(){}
    focus(){}
  }
  const el=id=>{
    if(!nodes.has(id)) nodes.set(id,new Element());
    return nodes.get(id);
  };
  const document={
    getElementById:el,
    createElement:tag=>new Element(tag.toUpperCase()),
    querySelectorAll:()=>[],
    addEventListener:(name,handler)=>keys.set(name,handler),
  };
  const win={Cube:cube,CubeSession:Session};
  const app=require.resolve('../../game.js');
  const owned={document,window:win,Element,HTMLInputElement:Element,devicePixelRatio:1,
    matchMedia:()=>({matches:true,addEventListener:noop}),requestAnimationFrame:fn=>frames.push(fn)};
  const before=Object.fromEntries(Object.keys(owned).map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  try {
    Object.assign(globalThis,owned);
    delete require.cache[app];
    require(app);
    frames.shift()(10);
    const snap=()=>win.chromatic.snapshot();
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
  } finally {
    delete require.cache[app];
    for(const [key,descriptor] of Object.entries(before)){
      if(descriptor) Object.defineProperty(globalThis,key,descriptor);
      else delete globalThis[key];
    }
  }
});
