'use strict';
const path=require('node:path'),os=require('node:os'),fs=require('node:fs'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process'),{createCanvas}=require('@napi-rs/canvas');
const root=path.resolve(process.argv[2] || path.join(__dirname,'..'));
const model=require(path.join(root,'js/model')),renderer=require(path.join(root,'js/render'));
(async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'gallery-mov-'));
  try{
    const p=model.createProject('gallery');
    Object.assign(p,{width:450,height:254,fps:10,duration:6,backgroundMode:'transparent'});
    for(const [i,color] of ['#ff0000','#00ff00','#0000ff'].entries()){
      const canvas=createCanvas(i===1?40:100,i===1?100:40),c=canvas.getContext('2d');
      c.fillStyle=color;c.fillRect(0,0,canvas.width,canvas.height);
      const file=path.join(dir,i+'.png');fs.writeFileSync(file,canvas.toBuffer('image/png'));
      Object.assign(p.cards[i],{mediaPath:file,mediaType:'image',description:'Caption '+i,descriptionFont:'Georgia'});
    }
    const output=path.join(dir,'out.mov');
    await renderer.render(p,{createCanvas,outputPath:output});
    const raw=execFileSync('ffmpeg',['-v','error','-threads','2','-i',output,'-pix_fmt','rgba','-f','rawvideo','-'],{maxBuffer:32*1024*1024});
    const pixel=(n,x,y)=>{const k=((n*p.height+y)*p.width+x)*4;return raw.subarray(k,k+4);};
    assert.equal(raw.length,60*p.width*p.height*4);
    for(const [i,[x,y]] of [[114,85],[236,112],[359,85]].entries()){
      const middle=pixel(40,x,y);assert.ok(middle[i]>220 && middle[3]>245,'embedded source '+i);
      assert.ok(pixel(59,x,y)[3]<4,'transparent after exit '+i);
    }
    assert.ok(pixel(40,114,53)[3]<4,'landscape image fits in the box without stretching');
    assert.ok(pixel(40,270,112)[3]<4,'portrait image fits in the box without stretching');
    assert.ok(pixel(40,7,8)[3]<4);
    console.log('ProRes MOV: 60 frames, three actual media sources, preserved aspect ratios, transparent background and exit verified.');
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
