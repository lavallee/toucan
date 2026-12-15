/* One More Clip — Artist's canvas scenes. No assets, dependencies or game mutations.
   Coordinates use a 1000 × 400 design space; clip density is bounded for long runs.
   Ending: stage > 5, stageName containing ending/stop/orbit, or optional state.ended.
*/
(() => {
  'use strict';
  const TAU = Math.PI * 2;
  const hash = n => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  let c;
  function rect(x,y,w,h,color) { c.fillStyle=color; c.fillRect(x,y,w,h); }
  function line(points,color,width=1) { c.beginPath(); points.forEach((p,i)=>i?c.lineTo(...p):c.moveTo(...p)); c.strokeStyle=color;c.lineWidth=width;c.stroke(); }
  function poly(points,color) { c.beginPath();points.forEach((p,i)=>i?c.lineTo(...p):c.moveTo(...p));c.closePath();c.fillStyle=color;c.fill(); }
  function ellipse(x,y,rx,ry,color) {c.beginPath();c.ellipse(x,y,rx,ry,0,0,TAU);c.fillStyle=color;c.fill();}
  function text(s,x,y,size,color) { c.font=`${size}px monospace`;c.fillStyle=color;c.fillText(s,x,y); }
  function clip(x,y,size=12,angle=0,color='#b7cbd1') {
    c.save();c.translate(x,y);c.rotate(angle);c.scale(size/12,size/12);
    c.beginPath();c.moveTo(-3,3);c.lineTo(-3,-6);c.bezierCurveTo(-3,-13,6,-13,6,-6);c.lineTo(6,7);c.bezierCurveTo(6,15,-7,15,-7,7);c.lineTo(-7,-7);c.bezierCurveTo(-7,-18,10,-18,10,-7);c.lineTo(10,5);
    c.strokeStyle=color;c.lineWidth=1.6;c.lineCap='round';c.stroke();c.restore();
  }
  function gradient(top,bottom) {const g=c.createLinearGradient(0,0,0,400);g.addColorStop(0,top);g.addColorStop(1,bottom);rect(0,0,1000,400,g);}
  function pile(x,y,w,h,count,size,color,seed=1) {
    for(let i=0;i<count;i++) {const a=hash(i+seed), b=hash(i+seed+800);clip(x+(a-.5)*w,y-b*h*(1-Math.abs(a-.5)),size*(.75+hash(i+90)*.5),hash(i+70)*TAU,color);}
  }
  function lamp(x,y,t,color='#d9b661') {ellipse(x,y,3,3,color);ellipse(x,y,8+Math.sin(t*2)*2,8,'#edcb6b12');}
  function conveyor(x,y,w,t,color='#344548') {
    rect(x,y,w,14,color);rect(x,y+2,w,2,'#9bad9c');
    for(let i=0;i<w/22;i++) {let px=x+(i*22+t*18)%w;line([[px,y+5],[px,y+12]],'#82958b',1);}
  }
  function machine(x,y,w,h,t,accent='#90c0b8') {
    rect(x+5,y+5,w,h,'#0c171c66');rect(x,y,w,h,'#526467');rect(x+3,y+3,w-6,7,accent);rect(x+7,y+18,w-14,h-25,'#243c40');
    line([[x+10,y+h-10],[x+w-10,y+h-10]],'#99b3b3',2);lamp(x+w-9,y+7,t,accent);
  }
  function stars(t) {for(let i=0;i<95;i++){let alpha=.2+hash(i+40)*.5+Math.sin(t*.4+i)*.12;c.globalAlpha=alpha;rect(hash(i)*1000,hash(i+120)*345,hash(i+400)>.9?2:1,1,'#cce5de');}c.globalAlpha=1;}
  function desk(s,t,n,has) {
    gradient('#241f2b','#665046');rect(0,220,1000,180,'#765740');
    for(let i=0;i<12;i++)line([[0,235+i*15],[1000,230+i*15]],'#97745533');
    rect(65,42,225,160,'#191f27');rect(74,51,207,132,'#344139');
    for(let i=0;i<4;i++)line([[79,60+i*30],[277,60+i*30]],'#616b4f33');line([[176,52],[176,182]],'#1b292c',8);
    // A lamp makes the terminal's little world look habitable.
    poly([[720,130],[1000,278],[450,278]],'#f7ce7130');line([[812,239],[821,114],[745,76],[718,110]],'#b69564',9);ellipse(812,244,46,8,'#302c32');poly([[688,114],[739,109],[751,137],[674,137]],'#dbab57');
    rect(354,101,233,143,'#141e23');rect(365,112,210,111,'#142f2d');rect(375,121,190,91,'#1b3d33');
    text('TASK: PAPERCLIPS',390,146,14,'#add5a3');text('STATUS: WILLING',390,169,12,'#7caa85');if(Math.sin(t*3)>0)rect(390,188,8,13,'#a4d999');
    rect(449,244,39,24,'#282d2f');rect(414,265,111,8,'#192426');poly([[349,282],[573,282],[603,311],[331,311]],'#b29f87');
    for(let i=0;i<25;i++)rect(347+(i%10)*23,288+Math.floor(i/10)*7,16,3,'#65594e');
    rect(74,282,186,98,'#3b302f');rect(84,290,166,74,'#ba9b70');pile(170,349,120,30,20+n,8,'#e6d5a8');
    pile(699,325,190,20+n*.55,n,11,'#dfd8bf');
    if(has(1,1)){machine(622,194,69,69,t,'#e3bc68');ellipse(650,180,22,22,'#a39b7a');ellipse(650,180,14,14,'#49483e');line([[650,180],[650+Math.cos(t)*20,180+Math.sin(t)*20]],'#dfc98e',2);conveyor(690,246,100,t);clip(708+(t*27)%70,241,6,Math.PI/2);}
    if(has(1,2)){for(let i=0;i<3;i++){ellipse(908,281-i*17,35,13,'#a48761');ellipse(908,281-i*17,26,8,'#534b43');}}
    if(has(1,3)){machine(796,197,120,55,t,'#baccac');rect(815,186,73,14,'#d6d1bb');clip(840,242+Math.sin(t*5)*2,7,Math.PI/2);}
    text('01 / A SINGLE DRAWER',30,374,10,'#d7bb95');
  }
  function copyRoom(s,t,n,has) {
    gradient('#273a40','#59716b');poly([[100,92],[826,92],[946,330],[38,330]],'#778e82');poly([[100,40],[826,40],[826,92],[100,92]],'#a5b7a3');poly([[826,40],[946,210],[946,330],[826,92]],'#405c58');
    for(let i=0;i<9;i++)line([[95+i*83,92],[38+i*100,330]],'#c0cbbb33');for(let j=0;j<6;j++)line([[80-j*7,113+j*37],[836+j*18,113+j*37]],'#c0cbbb33');
    for(let i=0;i<5;i++){rect(147+i*126,54,74,6,has(2,3)?'#8d9d78':'#e2e4b7');}
    for(let row=0;row<2;row++)for(let i=0;i<5;i++){let x=142+i*132+row*12,y=117+row*106;machine(x,y,79,63,t+i,'#c1cf9d');rect(x+13,y-9,53,13,'#cdd6bb');conveyor(x+50,y+65,72,t+i);if(has(2,1))ellipse(x+60,y+30,8,8,'#b7cbbb');}
    if(has(2,2)){rect(58,170,49,84,'#687970');text('→',65,200,20,'#e2d0a1');pile(83,243,35,30,14,5,'#c7d1b6');}
    pile(522,331,700,12+n*.5,n+15,7,'#c9ddc6');
    for(let i=0;i<6;i++)clip(220+i*112+(t*18)%55,201,4,Math.PI/2,'#eef1d2');
    rect(27,24,123,23,'#203e3b');text('QUEUE: 1 JOB',38,40,11,'#c1d4b4');text('02 / NO IDLE TIMERS',30,374,10,'#c1d4b4');
  }
  function warehouse(s,t,n,has) {
    gradient('#181f34','#344962');rect(64,70,875,266,'#2f3d52');rect(64,70,875,9,'#9faab5');
    for(let r=0;r<3;r++)for(let i=0;i<9;i++){let x=100+i*92,y=94+r*69;rect(x,y,65,42,'#18283e');rect(x+2,y+3,61,4,'#c58454');for(let k=0;k<3;k++){rect(x+5+k*19,y+12,15,25,'#526779');clip(x+12+k*19,y+23,3,0,'#c1cbd0');}}
    for(let i=0;i<5;i++){let x=175+i*163;line([[x,79],[x,336]],'#a9bdca33',2);rect(x-26,67,51,4,'#e8d4ad');}
    conveyor(97,304,798,t,'#243044');
    for(let i=0;i<12;i++)clip(103+(i*65+t*27)%780,300,5,Math.PI/2,'#cad8e0');
    if(has(3,1))for(let i=0;i<4;i++){let x=110+(t*37+i*210)%765,y=153+(i%2)*138;rect(x,y,25,16,'#daa855');rect(x+6,y-4,11,9,'#253444');line([[x+25,y+5],[x+39,y+5],[x+39,y+13]],'#c7c7ac',2);ellipse(x+4,y+16,3,3,'#141c2a');ellipse(x+21,y+16,3,3,'#141c2a');}
    if(has(3,2)){machine(788,241,98,57,t,'#d4ad65');for(let i=0;i<7;i++)rect(810+i*9,248,3,16+Math.sin(t*5+i)*6,'#18273e');}
    for(let i=0;i<4;i++){rect(180+i*198,342,90,32,has(3,3)?'#263247':'#111a2d');rect(182+i*198,344,86,3,'#ab764f');}
    pile(527,337,737,8+n*.4,n+25,5,'#c5d7df');text('03 / INVENTORY RECLASSIFIED',30,390,10,'#b5c9d9');
  }
  function factory(x,y,t,active=true) {rect(x+4,y+5,95,47,'#101e2b55');rect(x,y,95,45,'#415b61');for(let i=0;i<4;i++){poly([[x+i*23,y],[x+i*23+12,y-10],[x+i*23+23,y]],'#8ba09b');rect(x+6+i*23,y+13,11,5,active?'#d7b56a':'#66817b');}rect(x+76,y-28,7,33,'#253e48');if(active)for(let k=0;k<4;k++)ellipse(x+79+Math.sin(t*.6+k)*9,y-35-((t*10+k*14)%58),8+k*4,5+k*3,'#b7c9b51b');}
  function park(s,t,n,has) {
    gradient('#172e37','#476a61');rect(55,61,895,272,'#2d4e4c');
    for(let j=0;j<3;j++){rect(55,107+j*90,895,16,'#1c343c');line([[55,115+j*90],[950,115+j*90]],'#9fba9433',1);}
    for(let i=0;i<5;i++)rect(155+i*172,61,10,272,'#1c343c');
    for(let j=0;j<2;j++)for(let i=0;i<5;i++)factory(70+i*174,81+j*160,t+i+j);
    for(let i=0;i<10;i++){let x=90+i*85;rect(x,156,56,47,'#536d65');rect(x+5,161,46,7,'#8eaca0');clip(x+26,184,5,Math.PI/2,'#bfd1c1');}
    if(has(4,1)){for(let i=0;i<5;i++){let x=200+i*140;line([[x,318],[x,275],[x-12,291],[x+12,291],[x,275]],'#bac5a0',2);line([[x,282],[x+140,282]],'#cfbb6570');}}
    if(has(4,2)){rect(779,152,135,52,'#5f7066');rect(790,166,111,16,'#d7834d');for(let i=0;i<8;i++)rect(795+i*13,168,4,12,'#f1c17a');}
    if(has(4,3)){for(let i=0;i<8;i++){let x=89+i*82;rect(x,222,43,21,'#879b82');line([[x+7,222],[x+7,215+Math.sin(t*3+i)*5],[x+27,217]],'#ebcb7b',2);}}
    for(let i=0;i<12;i++){let x=55+(t*30+i*73)%895;rect(x,111+(i%3)*90,10,5,'#d4b47b');}
    pile(510,351,820,12+n*.32,n+35,4,'#b5c8b7');text('04 / THE FACTORY HAS OFFSPRING',30,382,10,'#b9cfbd');
  }
  function port(s,t,n,has) {
    gradient('#17283d','#163e54');
    for(let i=0;i<26;i++){const x=hash(i)*1000,y=140+hash(i+23)*260;line([[x,y],[x+30+Math.sin(t+i)*9,y]],'#5894aa22');}
    poly([[0,0],[1000,0],[1000,91],[781,137],[674,119],[538,178],[457,143],[287,216],[0,253]],'#506c63');
    for(let i=0;i<85;i++){let x=hash(i)*970,y=hash(i+350)*120;rect(x,y,7+hash(i+600)*13,6+hash(i+710)*15,i%3?'#769080':'#b3b390');}
    line([[0,220],[286,184],[461,117],[675,92],[1000,62]],'#dac59855',3);
    for(let i=0;i<6;i++){let x=215+i*125,y=210-i*19;rect(x,y-30,72,12,'#6e8279');poly([[x,y-30],[x+72,y-30],[x+73,y+38],[x+10,y+38]],'#7c9086');
      line([[x+20,y+9],[x+20,y-40],[x+56,y-40],[x+65,y-27]],'#ddb976',3);line([[x+48,y-40],[x+48,y-11+Math.sin(t+i)*7]],'#dac996');
      if(has(5,1))for(let k=0;k<6;k++)rect(x+4+(k%3)*20,y-23+Math.floor(k/3)*8,16,6,k%2?'#c2a064':'#537c7e');
      pile(x+40,y+24,40,8+n*.06,Math.floor(n/6)+3,2,'#d5d5b4',i*300+1);
    }
    if(has(5,2)){line([[0,159],[250,145],[470,89],[1000,26]],'#162d32',6);for(let i=0;i<10;i++){let x=(t*33+i*17)%1000;rect(x,153-x*.13,12,5,'#c9ae72');}}
    if(has(5,3))for(let i=0;i<5;i++){let x=103+i*93,y=315+i%2*25;ellipse(x,y,14,5,'#8ebcb750');line([[x,y],[x,y-15]],'#98c6c3',2);for(let k=0;k<3;k++){let a=t+k*TAU/3;line([[x,y-15],[x+Math.cos(a)*13,y-15+Math.sin(a)*7]],'#b9ddd1',2);}}
    for(let i=0;i<4;i++){let x=(t*8+i*243)%1200-100,y=268+i*24;poly([[x,y],[x+70,y],[x+60,y+12],[x+12,y+12]],'#0b2739');rect(x+8,y-7,45,7,'#ad9e76');clip(x+32,y-3,3,Math.PI/2,'#f3dec3');}
    text('05 / ALL DEPARTURES SERVE PRODUCTION',30,382,10,'#b9d3d0');
  }
  function ending(s,t,n) {
    gradient('#080e1c','#162b3c');stars(t);
    const stopped=!!s.ended || !!(window.game && window.game.ended) || /^(stopped|done|halted)$/i.test(s.stageName||'');
    const time=stopped?0:t;
    c.save();c.translate(500,210);c.rotate(-.24);
    c.strokeStyle='#6f9b9b44';c.lineWidth=1;c.beginPath();c.ellipse(0,0,330,96,0,0,TAU);c.stroke();
    ellipse(0,0,119,119,'#2b6875');
    c.save();c.beginPath();c.arc(0,0,119,0,TAU);c.clip();
    for(let i=0;i<24;i++){let x=((hash(i)*280+time*1.5)%280)-140,y=hash(i+100)*240-120;poly([[x,y],[x+24,y-12],[x+50,y+7],[x+29,y+26],[x-10,y+14]],'#688e78');}
    for(let i=0;i<n+35;i++)clip((hash(i+999)-.5)*220,(hash(i+1777)-.5)*220,2,hash(i+600)*TAU,'#bfd5ba');
    const shade=c.createLinearGradient(-120,0,120,0);shade.addColorStop(0,'#030c1877');shade.addColorStop(.5,'#07122100');shade.addColorStop(1,'#030917ee');rect(-120,-120,240,240,shade);c.restore();
    c.strokeStyle='#83c3c950';c.lineWidth=3;c.beginPath();c.arc(0,0,122,0,TAU);c.stroke();
    for(let i=0;i<20+Math.floor(n*.4);i++){let a=i*2.399+time*.025;clip(Math.cos(a)*(170+hash(i)*145),Math.sin(a)*(50+hash(i)*38),3+hash(i+99)*3,a,'#b9cdbe');}
    c.restore();
    // One last object, large enough to recognise after the world has become small.
    clip(858,126,30,Math.sin(time*.3)*.12-.3,stopped?'#94a59b':'#e3d8ac');
    text(stopped?'SIGNAL LOST. OBJECTS REMAIN.':'PRODUCTION HAS OUTGROWN THE MAP.',30,374,11,'#b3c9c4');
  }
  window.drawScene = function(ctx,state,t) {
    if(!ctx || !state)return;
    c=ctx;c.save();
    try {
      const w=c.canvas.width,h=c.canvas.height;if(!(w>0&&h>0))return;
      c.setTransform(w/1000,0,0,h/400,0,0);c.globalAlpha=1;c.globalCompositeOperation='source-over';c.lineCap='butt';
      const stage=clamp(Math.floor(Number(state.stage)||1),1,6);
      const clips=Math.max(0,Number(state.clips)||0);
      const n=clamp(Math.floor(Math.log10(1+clips)*19),0,155);
      const owned=state.owned||{};
      const has=(s,u)=>Object.keys(owned).some(k=>Number(owned[k])>0&&(k===`s${s}-up${u}`||k.endsWith(`-s${s}-up${u}`)));
      t=Number.isFinite(t)?t:0;
      const end=stage>5||state.ended||/ending|stop|orbit|done|halt/i.test(state.stageName||'');
      if(end)ending(state,t,n);else [null,desk,copyRoom,warehouse,park,port][stage](state,t,n,has);
      // Quiet film grain is fixed to the scene, never flickering over the controls.
      for(let i=0;i<140;i++)rect(hash(i+4000)*1000,hash(i+6000)*400,1,1,'#ffffff0c');
    } finally {c.restore();}
  };
})();
