'use strict';
const assert=require('node:assert/strict'), path=require('node:path'), fs=require('node:fs'), os=require('node:os');
const {createCanvas}=require('@napi-rs/canvas'),{execFileSync}=require('node:child_process');
const root=path.resolve(process.argv[2] || path.join(__dirname,'..'));
const model=require(path.join(root,'js/model')),renderer=require(path.join(root,'js/render')),scene=require(path.join(root,'js/showcase'));
const ff=(...args)=>execFileSync('ffmpeg',['-v','error','-y',...args],{maxBuffer:24*1024*1024});
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'showcase-test-'));
 try {
  const p=model.createProject('showcase');Object.assign(p,{width:350,height:198,fps:12,duration:4});
  const w=p.width,h=p.height,b=scene.layout(p),x=Math.round(b.x*b.scale),y=Math.round(b.y*b.scale);
  const image=path.join(dir,'image.png'),video=path.join(dir,'video.mp4'),output=path.join(dir,'result.mov');
  const png=createCanvas(120,100),paint=png.getContext('2d');paint.fillStyle='#14ee34';paint.fillRect(35,25,50,50);fs.writeFileSync(image,png.toBuffer('image/png'));
  ff('-f','lavfi','-i','color=red:s=60x60:r=12:d=1','-f','lavfi','-i','color=blue:s=60x60:r=12:d=4','-filter_complex','[0:v][1:v]concat=n=2:v=1:a=0[v]','-map','[v]','-threads','1',video);
  const textCalls=new Map();
  function trace(width,height){
    const c=createCanvas(width,height),ctx=c.getContext('2d'),draw=ctx.fillText;
    ctx.fillText=function(value,...args){textCalls.set(value,this.font);return draw.call(this,value,...args);};return c;
  }
  const s=p.showcase;
  Object.assign(s,{rarity:'EPIC',rarityFont:'DejaVu Sans Mono',name:'Crystal',nameFont:'DejaVu Serif'});
  s.details.forEach((row,i)=>Object.assign(row,{text:'Row '+i,font:['DejaVu Serif','DejaVu Sans Mono','DejaVu Sans'][i]}));
  function pixels(){return ff('-i',output,'-pix_fmt','rgba','-threads','1','-f','rawvideo','pipe:1');}
  function at(data,frame,x,y){const offset=(frame*w*h+y*w+x)*4;return data.subarray(offset,offset+4);}
  // Unclipped frames can reuse the opaque backdrop. Compare every channel,
  // including the antialiased edges of both wipes, at non-integral scales.
  for(const [width,height] of [[350,198],[198,350]]){
    const sample=Object.assign({},p,{width,height});
    const backdrop=scene.renderBackdrop(sample,createCanvas);
    for(const t of [0,.29,.58,1.88,3.6,4]){
      const renderPixels=background=>{
        const context=createCanvas(width,height).getContext('2d');
        scene.draw(context,sample,t,png,background);
        return Buffer.from(context.getImageData(0,0,width,height).data);
      };
      assert.ok(renderPixels(null).equals(renderPixels(backdrop)),'backdrop parity at '+t+' ('+width+'×'+height+')');
    }
  }
  Object.assign(p.cards[0],{mediaPath:image,mediaType:'image'});
  await renderer.render(p,{createCanvas:trace,outputPath:output});
  let data=pixels();assert.equal(data.length,48*w*h*4);
  const alpha=(frame,x,y)=>at(data,frame,x,y)[3];
  assert.equal(alpha(0,x,y),0);assert.ok(alpha(3,w-3,h/2)>240);assert.equal(alpha(3,0,h/2),0);
  assert.equal(alpha(47,x,y),0);assert.ok(at(data,24,x,y)[1]>200);assert.ok(at(data,24,x+32,y)[1]<100);
  assert.ok(alpha(43,w/2,h-5)>240);assert.equal(alpha(43,w/2,0),0);
  for(const [text,font] of [[s.name,s.nameFont],[s.rarity,s.rarityFont],...s.details.map(r=>[r.text,r.font])]) assert.ok(textCalls.get(text)?.includes(font),text);
  Object.assign(p.cards[0],{mediaPath:video,mediaType:'video',mediaOffset:.2,mediaX:16,mediaScale:75});
  await renderer.render(p,{createCanvas,outputPath:output});data=pixels();
  assert.ok(at(data,8,x+16,y)[0]>175,'first video color');assert.ok(at(data,23,x+16,y)[2]>175,'second video color');
  console.log('Showcase MOV checked for transparency, wipes, still alpha, video playback and five font selections.');
 } finally { fs.rmSync(dir,{recursive:true,force:true}); }
})().catch(e=>{console.error(e);process.exitCode=1;});
