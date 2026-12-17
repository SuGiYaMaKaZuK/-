(function (root, factory) {
  'use strict';
  const api=factory(root.CardSpin || require('./spin'), root.CardSpinArt || require('./spin-art'),
    root.CardSpinGL || require('./spin-webgl'), root.CardSpinCaption || require('./spin-caption'));
  if (typeof module==='object' && module.exports) module.exports=api;
  root.CardSpinRender=api;
}(typeof window==='undefined'?this:window, function (spin,art,gpu,caption) {
  'use strict';

  function background(p) {
    if (p.backgroundMode!=='solid') return [0,0,0,0];
    const rgb=parseInt(p.backgroundColor.slice(1),16);
    return [rgb>>16,(rgb>>8)&255,rgb&255,255];
  }
  function clamp(value,maximum=1) {return value<0?0:value>maximum?maximum:value;}

  // Software path for machines without WebGL 2. Inverse-map pixel centers
  // onto the actual 3D planes. No affine strips, cracks or mirrored backs.
  function paint(out,w,h,board,tex,cover) {
    const {inverse:m,shade,opacity}=board;
    const {pixels,width,height,crop}=tex;
    let x0=w,y0=h,x1=0,y1=0;
    for(const u of [-1.18,1.18]) for(const v of [-1.16,1.16]) {
      const {x,y}=spin.projectPoint(board,u,v);
      x0=Math.min(x0,x); x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
    }
    const xStart=Math.max(0,Math.floor(x0)-1),xEnd=Math.min(w,Math.ceil(x1)+1);
    const yStart=Math.max(0,Math.floor(y0)-1),yEnd=Math.min(h,Math.ceil(y1)+1);
    const sx=crop.width*width*.5, sy=crop.height*height*.5;
    const tx=sx+crop.x*width-.5, ty=sy+crop.y*height-.5;
    for (let y=yStart;y<yEnd;y++) {
      const my=m[1]*(y+.5)+m[2],ny=m[4]*(y+.5)+m[5],dy=m[7]*(y+.5)+m[8];
      for (let x=xStart,offset=(y*w+xStart)*4;x<xEnd;x++,offset+=4) {
        if (cover && y>=cover[x] && y<cover[x+w]) continue;
        const inv=1/(m[6]*(x+.5)+dy),u=(m[0]*(x+.5)+my)*inv,v=(m[3]*(x+.5)+ny)*inv;
        const dx=Math.abs(u)-.91,dy0=(Math.abs(v)-1)/spin.aspect+.09;
        if (!(dx<.27 && dy0<.375))continue;
        const edge=dx>0 && dy0>0 ? Math.sqrt(dx*dx+dy0*dy0) : Math.max(dx,dy0);
        const pixel=Math.max(1e-6,Math.abs(inv)*(dx>dy0?
          Math.abs(m[0]-u*m[6])+Math.abs(m[1]-u*m[7]):
          (Math.abs(m[3]-v*m[6])+Math.abs(m[4]-v*m[7]))/spin.aspect));
        let alpha=clamp((.09-edge)/pixel+.5);
        let shadow=0;
        if (alpha<1) {
          const sy0=(Math.abs(v-.055)-1)/spin.aspect+.09;
          const distance=dx>0 && sy0>0?Math.sqrt(dx*dx+sy0*sy0):Math.max(dx,sy0);
          const mix=clamp(distance/.26);
          shadow=(1-alpha)*.33*(1-mix*mix*(3-2*mix));
          if (shadow<.001 && !alpha)continue;
        }
        const rim=.40*clamp((edge-.078)/pixel+.5);
        let r=17,g=20,b=30;
        const px=tx+sx*u, py=ty+sy*v;
        if (alpha && px>=-.5001 && px<width-.4999 && py>=-.5001 && py<height-.4999) {
          const X=clamp(px,width-1),Y=clamp(py,height-1),xx=X|0,yy=Y|0;
          const i=(yy*width+xx)*4,j=i+(xx+1<width?4:0),k=i+(yy+1<height?width*4:0),l=k+j-i;
          const fx=X-xx,fy=Y-yy;
          const a=(1-fx)*(1-fy),bc=fx*(1-fy),c=(1-fx)*fy,d=fx*fy;
          r=pixels[i]*a+pixels[j]*bc+pixels[k]*c+pixels[l]*d;
          g=pixels[i+1]*a+pixels[j+1]*bc+pixels[k+1]*c+pixels[l+1]*d;
          b=pixels[i+2]*a+pixels[j+2]*bc+pixels[k+2]*c+pixels[l+2]*d;
          const opacity=(pixels[i+3]*a+pixels[j+3]*bc+pixels[k+3]*c+pixels[l+3]*d)/255;
          r=r*opacity+17*(1-opacity);g=g*opacity+20*(1-opacity);b=b*opacity+30*(1-opacity);
        }
        // Opaque interiors replace the destination even when the source
        // itself has alpha (it was composited over the panel color above).
        if (alpha===1 && opacity===1 && rim===0) {
          out[offset]=r*shade;out[offset+1]=g*shade;out[offset+2]=b*shade;out[offset+3]=255;
          continue;
        }
        alpha*=opacity;shadow*=opacity;
        const under=(1-alpha-shadow)*out[offset+3]/255,combined=alpha+shadow+under;
        const tone=(1-rim)*shade*alpha/combined,glint=rim*255*alpha/combined;
        out[offset]=r*tone+glint+(12*shadow+out[offset]*under)/combined;
        out[offset+1]=g*tone+glint+(6*shadow+out[offset+1]*under)/combined;
        out[offset+2]=b*tone+glint+(11*shadow+out[offset+2]*under)/combined;
        out[offset+3]=combined*255;
      }
    }
  }
  // For a level camera, u and the perspective denominator are constant
  // down each column. The opaque interior of a front face occludes the
  // back row. Leave the rounded corners, rim, shadow and fading panels to
  // normal blending. This does not depend on opacity of the input media.
  function frontCover(w,h,panels) {
    const spans=new Int32Array(2*w);
    for (const board of panels) {
      const m=board.inverse;
      if (!board.front || board.opacity!==1 || m[1]!==0 || m[7]!==0 || !m[4]) continue;
      const a=spin.projectPoint(board,-.9,0).x, b=spin.projectPoint(board,.9,0).x;
      const start=Math.max(0,Math.floor(Math.min(a,b))), end=Math.min(w,Math.ceil(Math.max(a,b)));
      for(let x=start;x<end;x++) {
        const X=x+.5, d=m[6]*X+m[8], u=(m[0]*X+m[2])/d;
        if (Math.abs(u)>.9) continue;
        // |u| <= .9 and |v| <= .93 are inside both straight sections.
        // The AA footprint must also be fully inside the face.
        const du=Math.abs(m[0]-u*m[6]);
        const dv=(Math.abs(m[3])+Math.abs(m[6])+Math.abs(m[4]))/spin.aspect;
        if (Math.max(du,dv)>.14*Math.abs(d)) continue;
        const center=-(m[3]*X+m[5])/m[4], extent=.93*Math.abs(d/m[4]);
        spans[x]=Math.max(0,Math.ceil(center-extent));
        spans[w+x]=Math.min(h,Math.floor(center+extent));
      }
    }
    return spans;
  }
  function software(w,h,color,panels,images) {
    const out=new Uint8ClampedArray(w*h*4);
    if (color[3]) new Uint32Array(out.buffer).fill(new Uint32Array(Uint8Array.from(color).buffer)[0]);
    const spans=panels.length>1 && panels[0].inverse[7]===0?frontCover(w,h,panels):null;
    for (const board of panels) paint(out,w,h,board,images[board.slot],board.front?null:spans);
    return out;
  }

  // CEP can display a local file while forbidding texture uploads and pixel
  // reads. In that case preview it with a small projected mesh using drawImage
  // only. The exporter always receives its own decoded buffers from FFmpeg.
  function displayOnly(ctx,width,height,color,panels,images) {
    ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,width,height);
    if (color[3]) {ctx.fillStyle='rgb('+color.slice(0,3).join(',')+')';ctx.fillRect(0,0,width,height);}
    for (const board of panels) {
      const {source,crop}=images[board.slot];
      const corners=board.corners;
      ctx.save();ctx.beginPath();
      corners.forEach(({x,y},i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));
      ctx.closePath();ctx.clip();ctx.globalAlpha=board.opacity;ctx.fillStyle='#11141e';ctx.fillRect(0,0,width,height);
      if (source) {
        const n=5, pts=[];
        ctx.globalAlpha=board.shade*board.opacity;
        for(let j=0;j<=n;j++)for(let i=0;i<=n;i++)pts.push(spin.projectPoint(board,2*i/n-1,2*j/n-1));
        function triangle(a,b,c,i,j,step) {
          const ux=(b.x-a.x)*step,uy=(b.y-a.y)*step,vx=(c.x-a.x)*step,vy=(c.y-a.y)*step;
          const x=(a.x+b.x+c.x)/3,y=(a.y+b.y+c.y)/3;
          ctx.save();ctx.beginPath();
          for(const p of [a,b,c]) {
            const expand=1+.9/Math.max(1,Math.hypot(p.x-x,p.y-y));
            ctx.lineTo(x+(p.x-x)*expand,y+(p.y-y)*expand);
          }
          ctx.closePath();ctx.clip();
          ctx.setTransform(ux,uy,vx,vy,a.x,a.y);
          ctx.drawImage(source,-i-n*crop.x/crop.width,-j-n*crop.y/crop.height,n/crop.width,n/crop.height);
          ctx.restore();
        }
        for(let j=0;j<n;j++)for(let i=0;i<n;i++) {
          const k=j*(n+1)+i;
          triangle(pts[k],pts[k+1],pts[k+n+1],i,j,1);
          triangle(pts[k+n+2],pts[k+n+1],pts[k+1],i+1,j+1,-1);
        }
      }
      ctx.restore();
    }
    ctx.restore();
  }
  // A paused frame is unchanged while the editor moves the camera. During
  // playback use Chromium's presentation counter, not a rounded timecode.
  // Invalidating while seeking also refreshes the very first paused frame.
  function frameToken(source) {
    if (!source.videoWidth) return null;
    if (source.seeking || source.readyState<2) return NaN;
    if (source.paused || source.ended) return source.currentTime;
    if (source.getVideoPlaybackQuality) {
      const frames=source.getVideoPlaybackQuality().totalVideoFrames;
      if (frames>0) return -frames;
    }
    return NaN;
  }
  function create(createCanvas, options={}) {
    const cache=new Map(), samples=[], captions=caption.create(createCanvas);
    let renderer, failed=false, restricted=false;
    function texture(input,slot,base,card,ratio,useGPU,demo) {
      if (demo) {
        const i=slot%4;
        if (!samples[i]) samples[i]=art.draw(options.illustrate?createCanvas(135,240):createCanvas(540,960),i);
        input=samples[i];
      }
      if (!input) return {pixels:new Uint8Array([17,20,30,255]),width:1,height:1,crop:{x:0,y:0,width:1,height:1}};
      if (input.pixels) return input;
      const width=input.videoWidth || input.naturalWidth || input.width;
      const height=input.videoHeight || input.naturalHeight || input.height;
      if (!(width>0 && height>0))return texture(null,slot,base,card,ratio,useGPU,false);
      const crop=spin.crop(base,card,width,height);
      const token=frameToken(input);
      if (useGPU) return {source:input,width,height,crop,token};
      let entry=cache.get(slot);
      // Avoid reading a full 4K phone video into JS for a small preview.
      const projected=base.pickSlot===slot?Math.max(base.pickWidth,base.width):base.width;
      const scale=Math.min(1,1.2*ratio*projected/(width*crop.width),2048/Math.max(width,height));
      const w=Math.max(1,Math.ceil(width*scale)),h=Math.max(1,Math.ceil(height*scale));
      if (!entry || entry.width!==w || entry.height!==h) {
        const ctx=createCanvas(w,h).getContext('2d',{willReadFrequently:true});
        entry={width:w,height:h,ctx}; cache.set(slot,entry);
      }
      if (input!==entry.source || token!==entry.token ||
          (input.videoWidth && Math.abs(input.currentTime-entry.time)>.08)) {
        entry.ctx.clearRect(0,0,w,h);entry.ctx.drawImage(input,0,0,w,h);
        entry.pixels=entry.ctx.getImageData(0,0,w,h).data;
        entry.source=input; entry.time=input.currentTime; entry.token=token;
      }
      entry.crop=crop; return entry;
    }
    function render(p,time,inputs,width,height,destination) {
      const base=spin.layout(p), ratio=width/p.width;
      const target={...p,width,height};
      const panels=spin.scene(target,time,{...base,f:base.f*ratio});
      const color=background(p), pick=spin.pickup.transition(p,time,base.items);
      if (pick) {
        base.pickSlot=pick.slot;
        base.pickWidth=spin.pickup.layout(p).width;
      }
      function finish(pixels) {
        if (pick && pick.copy>0) captions.overlay(destination,pixels,target,pick.copy);
        return pixels;
      }
      function textures(useGPU) {
        const result=[];
        for(const i of (pick && pick.fade===1?[pick.slot]:base.items.indices)) {
          result[i]=texture(inputs[i],i,base,p.cards[i],ratio,useGPU,base.items.demo || options.illustrate);
        }
        for(const key of cache.keys())if (!result[key]) cache.delete(key);
        return result;
      }
      if (!failed && !options.software) {
        let result;
        try {
          if (!renderer) renderer=gpu.create(createCanvas);
          result=renderer.render(width,height,color,panels,textures(true),destination);
        } catch (e) {
          if (renderer) renderer.dispose();
          renderer=null; failed=true;
          if (options.onFallback) options.onFallback(e);
        }
        if (!failed) return finish(result);
      }
      let buffers;
      if (!restricted) {
        try { buffers=textures(false); }
        catch (error) {
          if (!destination || error.name!=='SecurityError')throw error;
          restricted=true;
        }
      }
      if (restricted) {
        displayOnly(destination,width,height,color,panels,textures(true));
        return finish();
      }
      const pixels=software(width,height,color,panels,buffers);
      if (!destination) return finish(pixels);
      const data=destination.createImageData(width,height);
      data.data.set(pixels);destination.putImageData(data,0,0);
      finish();
    }
    return {
      draw:(ctx,p,time,inputs=[])=>render(p,time,inputs,ctx.canvas.width,ctx.canvas.height,ctx),
      frame:(p,time,inputs=[])=>render(p,time,inputs,p.width,p.height),
      dispose() {
        if (renderer) renderer.dispose();
        renderer=null;cache.clear();samples.length=0;captions.clear();
      }
    };
  }
  return {create,background};
}));
