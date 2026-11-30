const {test}=require('node:test'),assert=require('node:assert/strict');

test('screen controls apply one legal turn, ignore repeating key presses, and undo via actual session',()=>{
 const nodes=new Map(),handlers=new Map(),frames=[],noop=()=>{};
 const ctx={beginPath:noop,clearRect:noop,closePath:noop,ellipse:noop,fill:noop,fillText:noop,lineTo:noop,moveTo:noop,setTransform:noop,stroke:noop,createRadialGradient:()=>({addColorStop:noop})};
 class Element {
   constructor(){this.dataset={};this.children=[];this.style={setProperty:noop};this.events=new Map();}
   append(...els){for(const e of els){this.children.push(e);if(e.id)nodes.set(e.id,e);}}
   replaceChildren(){this.children=[];}
   addEventListener(k,f){this.events.set(k,f);}
   setAttribute(k,v){(this.attrs??={})[k]=v;}
   showModal(){this.open=true;}
   close(){this.open=false;}
   focus(){this.focused=true;}
   setPointerCapture(id){this.pointerCapture=id;}
   getContext(){return ctx;}
   getBoundingClientRect(){return {width:800,height:500,left:0,right:800,top:0,bottom:500};}
 }
 const el=id=>{if(!nodes.has(id))nodes.set(id,new Element());return nodes.get(id);};
 const win={Cube:require('../model.js'),CubeSession:require('../session.js')};
 const modifiers=['', "'", '2'].map(mod=>Object.assign(new Element(),{dataset:{mod}}));
 for(const item of modifiers)item.querySelector=()=>({textContent:''});
 const doc={getElementById:el,createElement:()=>Object.assign(new Element(),{querySelector:()=>({textContent:''})}),querySelectorAll:q=>q==='[data-mod]'?modifiers:q==='[data-face]'?el('face-controls').children:[],addEventListener:(k,f)=>handlers.set(k,f)};
 Object.assign(globalThis,{document:doc,window:win,Element,HTMLInputElement:Element,devicePixelRatio:1,matchMedia:()=>({matches:true,addEventListener:noop}),requestAnimationFrame:fn=>frames.push(fn)});
 const frame=t=>frames.shift()(t);
 try{
   require('../game.js');
   const snap=()=>win.chromatic.snapshot();
   frame(10);
   assert.equal(snap().solved,true);
   const button=el('face-controls').children.find(b=>b.dataset.face==='R');
   button.events.get('click')();
   assert.equal(snap().queued,1);
   let prevented=false;
   handlers.get('keydown')({key:'R',repeat:true,preventDefault(){prevented=true;}});
   assert.equal(prevented,true);
   assert.equal(snap().queued,1);
   frame(20);frame(25);
   assert.equal(snap().solved,false);
   assert.equal(snap().legal,true);
   assert.deepEqual(snap().history,['R']);
   assert.equal(el('moves').textContent,'1');
   el('undo').onclick();
   frame(30);frame(35);
   assert.equal(snap().solved,true);
   assert.deepEqual(snap().history,[]);
   assert.equal(el('moves').textContent,'2');
   assert.equal(el('mode-label').textContent,'ASSISTED');
   el('help').onclick();
   assert.equal(el('help-dialog').open,true);
   const press=(key,extras={})=>handlers.get('keydown')({key,preventDefault(){},...extras});
   press('R');assert.equal(snap().queued,0);
   el('play').onclick();assert.equal(el('help-dialog').open,false);
   modifiers[1].events.get('click')();
   assert.equal(button.attrs['aria-label'],'Coral · Right inverse turn');
   button.events.get('click')();frame(40);frame(45);
   assert.deepEqual(snap().history,["R'"]);
   press('Z');frame(50);frame(55);assert.equal(snap().solved,true);
   press('r',{altKey:true,code:'KeyR'});frame(60);frame(65);
   assert.deepEqual(snap().history,['R2']);
   const stage=el('stage'), drag={clientX:100,clientY:100,pointerId:1,button:0,isPrimary:true};
   const home=snap().view;
   stage.events.get('pointerdown')(drag);
   stage.events.get('pointermove')({...drag,clientX:200,clientY:120});
   stage.events.get('pointerup')({...drag,clientX:200,clientY:120});
   assert.notDeepEqual(snap().view,home);
   assert.deepEqual(snap().history,['R2']);
   el('home-view').onclick();assert.deepEqual(snap().view,home);
   el('scramble').onclick();frame(70);
   const scrambled=snap().faces;
   assert.equal(snap().solved,false);assert.equal(el('mode-label').textContent,'CHALLENGE');
   press('F',{shiftKey:true});frame(75);frame(80);assert.notDeepEqual(snap().faces,scrambled);
   el('restart').onclick();frame(85);assert.deepEqual(snap().faces,scrambled);
   el('reset').onclick();frame(90);assert.equal(snap().solved,true);assert.equal(el('mode-label').textContent,'FREE PLAY');
   el('letters').onchange({target:Object.assign(new Element(),{checked:false})});frame(95);
   assert.equal(el('net-F').children[0].textContent,'');assert.equal(el('net-F').children[4].textContent,'F');
 }finally{for(const k of ['document','window','Element','HTMLInputElement','devicePixelRatio','matchMedia','requestAnimationFrame'])delete globalThis[k];}
});
