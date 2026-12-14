/* One More Clip — original canvas scenes. No assets, dependencies or persistent state.
   Engine contract: drawScene(ctx, {stage, stageName, clips, perSecond, owned}, seconds).
   Optional state.ended (or window.game.ended) pulls back to the quiet orbital ending. */
(function () {
  'use strict';
  const TAU = Math.PI * 2;
  const rnd = n => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  let c;
  function box(x,y,w,h,fill) { c.fillStyle=fill; c.fillRect(x,y,w,h); }
  function line(points,color,width=1) { c.beginPath(); points.forEach((p,i)=>i?c.lineTo(...p):c.moveTo(...p)); c.strokeStyle=color;c.lineWidth=width;c.stroke(); }
  function poly(points,fill) { c.beginPath();points.forEach((p,i)=>i?c.lineTo(...p):c.moveTo(...p));c.closePath();c.fillStyle=fill;c.fill(); }
  function oval(x,y,rx,ry,color) { c.beginPath();c.ellipse(x,y,rx,ry,0,0,TAU);c.fillStyle=color;c.fill(); }
  function label(text,x,y,color='#8daca8',size=10) { c.fillStyle=color;c.font=`${size}px monospace`;c.fillText(text,x,y); }
  function clip(x,y,s,a,color='#d7e2de') {
    c.save();c.translate(x,y);c.rotate(a);c.scale(s,s);c.beginPath();
    c.moveTo(-3,4);c.lineTo(-3,-8);c.bezierCurveTo(-3,-17,10,-17,10,-8);c.lineTo(10,12);
    c.bezierCurveTo(10,24,-9,24,-9,12);c.lineTo(-9,-9);c.bezierCurveTo(-9,-28,17,-28,17,-9);c.lineTo(17,10);
    c.strokeStyle=color;c.lineWidth=2;c.lineCap='round';c.stroke();c.restore();
  }
  function pile(x,y,width,height,count,scale,seed=0,color='#c7d7d5') {
    for(let i=0;i<count;i++) {const r=rnd(i+seed),q=rnd(i+seed+73);clip(x+(r-.5)*width,y-q*height*(1-Math.abs(r-.5)*1.3),scale*(.7+rnd(i+193)*.5),rnd(i+29)*TAU,color);}
  }
  function sky(top,bottom) { const g=c.createLinearGradient(0,0,0,440);g.addColorStop(0,top);g.addColorStop(1,bottom);box(0,0,1000,440,g); }
  function stars(t) { for(let i=0;i<95;i++) oval(rnd(i)*1000,rnd(i+101)*420,.5+rnd(i+300),.5+rnd(i+300),`rgba(211,233,225,${.18+.35*(.5+.5*Math.sin(t*.4+i))})`); }
  function owned(s,id) { return Number(s.owned && s.owned[id])>0; }
  function density(s,base) { return Math.min(230,Math.max(0,Math.floor(22*Math.log2(1+Math.max(0,Number(s.clips)||0)/base)))); }
  function machine(x,y,scale,t,active) {
    c.save();c.translate(x,y);c.scale(scale,scale);oval(0,29,38,7,'#09252855');
    box(-29,-8,58,35,'#557b75');box(-23,-18,46,12,'#77958a');box(-20,22,8,14,'#273f3b');box(14,22,8,14,'#273f3b');
    box(-6,-38,12,27,'#bac4a6');box(-13,-13+(active?Math.sin(t*5)*5:0),26,8,'#dcb86e');
    oval(29,4,12,12,'#173c3b');line([[29,4],[29+Math.cos(t*3)*10,4+Math.sin(t*3)*10]],'#d3c68f',3);
    oval(-19,1,2,2,active?'#e6c472':'#5e6f65');c.restore();
  }
  function desk(s,t) {
    sky('#1d282c','#46403a');poly([[100,270],[500,0],[880,270]],'#dfb96b0a');
    box(66,60,210,145,'#15282c');box(74,68,194,129,'#273b3c');
    for(let i=0;i<16;i++)box(80+i*12,110+rnd(i)*50,6,80,'#233235');
    line([[172,68],[172,197]],'#526059',3);line([[74,135],[268,135]],'#526059',3);
    box(0,265,1000,175,'#9e7954');for(let i=0;i<8;i++)line([[0,285+i*23],[1000,281+i*23]],'#684e3730');
    poly([[50,319],[247,287],[297,365],[97,397]],'#d9d3b7');line([[96,335],[223,313]],'#a49d82');
    label('OBJECTIVE: PAPERCLIPS',96,352,'#777b68',9);
    box(682,244,132,30,'#302e27');line([[746,245],[773,110],[700,81]],'#6b7968',9);
    poly([[652,104],[723,92],[704,58],[672,61]],'#b5b39a');oval(681,104,33,6,'#f8dc95');
    const glow=c.createRadialGradient(620,295,5,620,295,340);glow.addColorStop(0,'#ffe0a936');glow.addColorStop(1,'#ffe0a900');box(200,130,700,310,glow);
    if(owned(s,'s1up1')) {box(430,345,185,63,'#5e4636');box(439,355,167,44,'#2d302b');box(502,403,45,4,'#e1bc7a');}
    if(owned(s,'s1up2')) {oval(344,263,35,35,'#373e36');oval(344,263,26,26,'#b4aa89');oval(344,263,8,8,'#4c5b50');line([[367,269],[428,287],[470,275]],'#c8cebc',2);}
    if(owned(s,'s1up3'))machine(815,270,1.25,t,true);
    oval(536,335,145,22,'#352c2444');pile(531,332,255,60,density(s,1),.57,0,'#e5e5ce');
    clip(355,355,.85,-.4,'#ecebd8');label('01 / DESK',31,35,'#dac7a0');
  }
  function workshop(s,t) {
    sky('#102a2c','#34534b');box(80,55,840,210,'#24433f');
    for(let i=0;i<6;i++) {box(110+i*140,74,95,80,'#71866b');box(115+i*140,79,85,70,'#354f48');line([[156+i*140,79],[156+i*140,149]],'#7a8a70',3);}
    poly([[80,265],[920,265],[1060,440],[-60,440]],'#56604d');
    for(let i=0;i<12;i++)line([[500+(i-6)*55,265],[500+(i-6)*140,440]],'#283d353f');
    for(let row=0;row<2;row++)for(let i=0;i<5;i++) {let x=150+i*173,y=220+row*105;
      box(x-53,y+20,106,11,'#ad9b6c');box(x-46,y+31,7,31,'#24362e');box(x+38,y+31,7,31,'#24362e');machine(x,y,.68,t+i*.3,owned(s,'s2up1')||Number(s.perSecond)>0);}
    if(owned(s,'s2up2')) {line([[100,185],[900,185]],'#b9b48a',10);for(let i=0;i<5;i++)line([[150+i*173,185],[150+i*173,211]],'#899f83',5);poly([[451,63],[550,63],[523,121],[479,121]],'#bcaf7f');}
    for(let i=0;i<5;i++){box(146+i*173,52,40,5,'#edc67d');if(owned(s,'s2up3'))oval(166+i*173,54,55,15,'#ffdd8a0b');}
    box(255,382,490,31,'#273f37');pile(500,389,450,45,density(s,25),.3,21);label('02 / WORKSHOP',31,35,'#b3c4a0');
    label('NO CLOSING TIME',795,412,'#a7b08c',10);
  }
  function building(x,y,w,h,roof,lit) {
    poly([[x,y],[x+w,y+12],[x+w,y+h+12],[x,y+h]],'#283b3d');poly([[x+w,y+12],[x+w+25,y-3],[x+w+25,y+h-3],[x+w,y+h+12]],'#1a3034');poly([[x,y],[x+25,y-15],[x+w+25,y-3],[x+w,y+12]],roof);
    for(let k=0;k<Math.floor(w/15);k++)box(x+6+k*15,y+22,5,8,lit?'#e5b36a':'#536263');
  }
  function district(s,t) {
    sky('#263744','#9a7060');oval(820,90,43,43,'#d1a37a');
    poly([[0,350],[1000,225],[1000,440],[0,440]],'#263e44');
    for(let row=0;row<3;row++)for(let i=0;i<7;i++) {let x=40+i*140+row*25,y=170+row*70;
      building(x,y,83,52,'#8c6c58',owned(s,'s3up2')||i%3===0);
      box(x+25,y-54,10,48,'#433e3c');for(let j=0;j<3;j++)oval(x+30+Math.sin(t*.3+i)*j*9,y-63-j*17-(t*7%17),9+j*5,6+j*3,'#a89c8920');}
    if(owned(s,'s3up1')) {line([[25,366],[920,366],[953,288],[121,191]],'#9a9c7c',8);for(let i=0;i<18;i++) {let x=(i*55+t*24)%920;box(25+x,360,16,6,'#c9c7a8');}}
    if(owned(s,'s3up3')) {building(745,355,130,47,'#c48c59',true);for(let i=0;i<4;i++)poly([[800+i*26,329],[815+i*26,351],[781+i*26,351]],'#baa181');}
    pile(540,423,680,40,density(s,350),.22,40);label('03 / CANNERY DISTRICT',31,35,'#edd0a2');
  }
  function city(s,t) {
    sky('#122737','#304b58');poly([[0,0],[365,0],[400,108],[335,203],[460,300],[375,440],[0,440]],'#416163');
    poly([[630,0],[1000,0],[1000,440],[655,440],[580,307],[665,199],[597,110]],'#405b58');
    for(let i=0;i<35;i++){let x=rnd(i+10)*1000,y=rnd(i+63)*440;if(x>340&&x<670)continue;
      box(x,y,25+rnd(i+80)*55,18+rnd(i+30)*25,'#203d46');box(x+3,y+3,20,4,owned(s,'s4up3')?'#d4b777':'#718d86');}
    for(let y=80;y<440;y+=100) {line([[0,y],[355,y]],'#7d8d77',2);line([[645,y],[1000,y]],'#7d8d77',2);}
    for(let i=0;i<13;i++) {let y=(i*37+t*9)%460;line([[460+Math.sin(y*.015)*32,y],[499+Math.sin(y*.015)*32,y]],'#91b4b129');}
    line([[280,217],[697,217]],'#899786',12);line([[280,217],[697,217]],'#283e44',7);
    if(owned(s,'s4up1'))for(let i=0;i<6;i++)box(280+(t*26+i*68)%417,214,22,5,'#e8bc76');
    if(owned(s,'s4up2')) {for(let i=0;i<8;i++){machine(727+i%4*63,275+Math.floor(i/4)*59,.36,t+i,true);}}
    for(let i=0;i<4;i++){box(378,272+i*28,35,15,'#a8ac89');box(564,103+i*28,40,17,'#a8ac89');}
    pile(220,384,275,95,density(s,5000),.15,61);pile(793,395,260,55,density(s,5000),.12,99);
    label('04 / ESTUARY CITY',31,35,'#d2d5b8');label('FREIGHT ONLY',447,241,'#aebfac',9);
  }
  const coast=[[320,62],[422,38],[495,70],[580,64],[653,104],[677,166],[740,190],[710,252],[631,272],[613,329],[531,381],[460,346],[411,373],[363,301],[281,278],[302,213],[259,153],[299,119]];
  function continent(s,t) {
    sky('#091e2a','#163c48');for(let i=0;i<24;i++)oval(rnd(i)*1000,rnd(i+56)*440,60+rnd(i+1)*80,1,'#5f979c13');
    poly(coast,'#6e8066');poly(coast.map(([x,y])=>[500+(x-500)*.9,215+(y-215)*.88]),'#7f8968');
    for(let i=0;i<28;i++){let x=355+rnd(i+7)*265,y=105+rnd(i+35)*190;poly([[x,y-12],[x-13,y+9],[x+12,y+9]],'#4c665c');}
    for(let i=0;i<15;i++) {let x=340+rnd(i+50)*290,y=110+rnd(i+80)*205;line([[x,y],[500,210],[575,280]],owned(s,'s5up3')?'#e5c67b88':'#a3ac8480',1);oval(x,y,2,2,'#f5d28b');
      let p=(t*.12+i*.17)%1;oval(x+(500-x)*p,y+(210-y)*p,1.5,1.5,'#f4d092');}
    if(owned(s,'s5up1'))for(let i=0;i<5;i++){let x=350+i*53,y=137+(i%2)*52;for(let j=0;j<4;j++) {c.beginPath();c.ellipse(x,y,18-j*4,10-j*2,0,0,TAU);c.strokeStyle='#bca17c';c.lineWidth=2;c.stroke();}}
    if(owned(s,'s5up2'))coast.forEach(([x,y],i)=>{if(i%2===0){box(x-5,y-4,10,8,'#c4c6a1');oval(x,y,13,13,'#e8b36818');}});
    pile(503,264,250,113,density(s,60000),.12,125,'#e2dfb7');
    c.strokeStyle='#91b5a32a';c.lineWidth=1;c.strokeRect(235,26,535,383);line([[235,26],[215,26],[215,46]],'#b3c4a8');
    label('05 / CONTINENT',31,35,'#b8cbb5');label('BORDERS: SUPPLY LINES',770,409,'#a2b9aa',9);
  }
  function ending(s,t) {
    sky('#070e19','#15242c');stars(t);const g=c.createRadialGradient(491,211,8,500,220,115);g.addColorStop(0,'#789484');g.addColorStop(.68,'#26454e');g.addColorStop(1,'#0c1b2b');oval(500,220,105,105,g);
    c.save();c.beginPath();c.arc(500,220,105,0,TAU);c.clip();c.translate(390,125);c.scale(.22,.44);poly(coast,'#82917b');pile(505,280,470,200,100,.35,125,'#c5ceb0');c.restore();
    c.beginPath();c.ellipse(500,220,157,41,-.25,0,TAU);c.strokeStyle='#758a7138';c.lineWidth=1;c.stroke();
    const n=Math.min(150,20+density(s,100000));for(let i=0;i<n;i++){const a=i*2.39996;clip(500+Math.cos(a)*158,220+Math.sin(a)*42,.08,a,'#a9baad');}
    clip(749,134,1.5,-.35,'#c6d2bb');label('OUTPUT SUSPENDED',32,35,'#9eafa3');label('A very large pile. A very small instruction.',32,408,'#7c9290',11);
  }
  window.drawScene=function(ctx,state,t) {
    if(!ctx||!state)return;c=ctx;t=Number.isFinite(t)?t:0;
    const canvas=ctx.canvas,w=canvas.clientWidth||canvas.width,h=canvas.clientHeight||canvas.height;
    c.save();c.scale(w/1000,h/440);c.lineJoin='round';
    // client sizes preserve an Engine-owned device-pixel-ratio transform.
    const ended=state.ended===true||state.stage==='end'||state.stage==='ending'||Number(state.stage)>5||(window.game&&window.game.ended===true);
    if(ended)ending(state,t);else ([desk,workshop,district,city,continent][Math.max(0,Math.min(4,(Number(state.stage)||1)-1))])(state,t);
    c.restore();
  };
})();
