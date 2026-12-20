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

  // The dark panel behind the media is opaque. Composite first, so arbitrary
  // RGB in transparent PNG texels never contaminates neighboring samples.
  function textureLevels({pixels,width,height}) {
    let rgb=new Uint8Array(pixels.buffer,pixels.byteOffset,pixels.byteLength);
    for(let i=3;i<rgb.length;i+=4) {
      if(rgb[i]===255)continue;
      rgb=rgb.slice();
      for(;i<rgb.length;i+=4) {
        const a=rgb[i];
        if(a===255)continue;
        rgb[i-3]=Math.round(17+(rgb[i-3]-17)*a/255);
        rgb[i-2]=Math.round(20+(rgb[i-2]-20)*a/255);
        rgb[i-1]=Math.round(30+(rgb[i-1]-30)*a/255);
        rgb[i]=255;
      }
      break;
    }
    return [{pixels:rgb,width,height}];
  }

  // Build only the levels actually seen, once per decoded picture. For odd
  // dimensions duplicate the last texel and keep coordinates in source units.
  function reduce(levels,index) {
    while (levels.length<=index) {
      const {pixels:src,width:w,height:h}=levels[levels.length-1];
      if (w===1 && h===1) return levels[levels.length-1];
      const width=Math.ceil(w/2),height=Math.ceil(h/2),pixels=new Uint8Array(width*height*4);
      for(let y=0,k=0;y<h;y+=2) {
        const row=y+1<h?w*4:0;
        for(let x=0,i=4*y*w;x<w;x+=2,i+=8,k+=4) {
          const j=x+1<w?i+4:i;
          for(let c=0;c<3;c++)pixels[k+c]=(src[i+c]+src[j+c]+src[i+row+c]+src[j+row+c]+2)>>2;
          pixels[k+3]=255;
        }
      }
      levels.push({pixels,width,height});
    }
    return levels[index];
  }
  function linear(tex,x,y,weight,sum) {
    const {pixels:p,width:w,height:h}=tex;
    const X=clamp(x,w-1),Y=clamp(y,h-1),ix=X|0,iy=Y|0;
    const i=(iy*w+ix)*4,j=i+(ix+1<w?4:0),k=i+(iy+1<h?w*4:0),l=k+j-i;
    const fx=X-ix,fy=Y-iy;
    const a=(1-fx)*(1-fy)*weight,b=fx*(1-fy)*weight,c=(1-fx)*fy*weight,d=fx*fy*weight;
    sum[0]+=p[i]*a+p[j]*b+p[k]*c+p[l]*d;
    sum[1]+=p[i+1]*a+p[j+1]*b+p[k+1]*c+p[l+1]*d;
    sum[2]+=p[i+2]*a+p[j+2]*b+p[k+2]*c+p[l+2]*d;
  }
  function enlarge(tex,x,y,mix,sum) {
    const ix=Math.floor(x),iy=Math.floor(y),fx=x-ix,fy=y-iy,gx=1-fx,gy=1-fy;
    const l=-.5*fx*gx*gx,r=-.5*gx*fx*fx,t=-.5*fy*gy*gy,b=-.5*gy*fy*fy;
    const mx=1-l-r,my=1-t-b,weight=mix/(1-(l+r)*(t+b));
    const cx=ix+(fx*fx*(3-2*fx)-l)/mx,cy=iy+(fy*fy*(3-2*fy)-t)/my;
    linear(tex,cx,cy,mx*my*weight,sum);
    linear(tex,ix-1,cy,l*my*weight,sum);linear(tex,ix+2,cy,r*my*weight,sum);
    linear(tex,cx,iy-1,t*mx*weight,sum);linear(tex,cx,iy+2,b*mx*weight,sum);
    if(mix<1)linear(tex,x,y,1-mix,sum);
  }
  // Use the footprint at the center of the plane to select a mip pair.
  // Within it the long-axis taps still follow the local perspective slope.
  function footprint(board,sx,sy,levels) {
    const m=board.inverse, center=spin.projectPoint(board,0,0);
    const s=1/Math.abs(m[6]*center.x+m[7]*center.y+m[8]);
    const x=m[0]*sx*s,y=m[3]*sy*s,z=m[1]*sx*s,w=m[4]*sy*s;
    const a=x*x+y*y,b=z*z+w*w,axis=a>=b?0:1,major=Math.sqrt(Math.max(a,b));
    const minor=Math.abs(x*w-y*z)/major;
    const lod=clamp(Math.log2(Math.max(minor/1.55,major/9.6)),24);
    const n=Math.floor(lod),fraction=lod-n,scale=1/(1<<n);
    const span=major*2**-lod;
    const taps=span<=1.3?1:Math.min(8,Math.ceil(span));
    const stride=clamp((span-1)*1.5)/taps;
    const mix=clamp((1-major)*5);
    return {tex:reduce(levels,n),other:fraction>.01?reduce(levels,n+1):null,scale,
      weight:(fraction>.01?1-fraction:1)/taps,second:fraction/taps,taps,mix:mix*mix*(3-2*mix),
      dx:m[axis]*sx*stride,dy:m[3+axis]*sy*stride,du:m[6+axis]*sx*stride,dv:m[6+axis]*sy*stride};
  }

  // With a level camera every row in a screen column sees exactly the
  // same horizontal footprint. Filter that column once in source space,
  // then resample it vertically. This avoids repeating an anisotropic
  // texture lookup per output pixel. The scratch column is reused.
  function column(tex,x,span,col) {
    const {pixels:p,width,height}=tex,row=width*4;
    const ix=Math.floor(x),f=x-ix,g=1-f;
    let a,b,c,d;
    if(span>3) {
      // Area coverage of the clipped outer texels, including edge extension.
      const lo=x+.5-span*.5,hi=lo+span;
      const start=clamp(Math.floor(lo),width-1),end=clamp(Math.floor(hi),width-1);
      for(let y=0,i=start*4,j=4;y<height;y++,i+=row,j+=4) {
        let r=0,g=0,b=0;
        for(let k=start,u=i;k<=end;k++,u+=4) {
          const weight=(k===end?hi:k+1)-(k===start?lo:k);
          r+=p[u]*weight;g+=p[u+1]*weight;b+=p[u+2]*weight;
        }
        col[j]=r/span;col[j+1]=g/span;col[j+2]=b/span;
      }
    } else {
      if(span<1) {
        const sharp=clamp((1-span)*5),h=f*f*(3-2*f)*sharp+f*(1-sharp);
        a=-.5*f*g*g*sharp;d=-.5*g*f*f*sharp;b=1-h-d;c=h-a;
      } else {
        const radius=(span-1)*.5;
        a=Math.max(0,radius-f)/span;d=Math.max(0,radius-g)/span;
        b=(g+radius)/span-a;c=(f+radius)/span-d;
      }
      const l=4*clamp(ix-1,width-1),m=4*clamp(ix,width-1);
      const n=4*clamp(ix+1,width-1),o=4*clamp(ix+2,width-1);
      for(let y=0,i=0,j=4;y<height;y++,i+=row,j+=4) {
        col[j]=p[i+l]*a+p[i+m]*b+p[i+n]*c+p[i+o]*d;
        col[j+1]=p[i+l+1]*a+p[i+m+1]*b+p[i+n+1]*c+p[i+o+1]*d;
        col[j+2]=p[i+l+2]*a+p[i+m+2]*b+p[i+n+2]*c+p[i+o+2]*d;
      }
    }
    for(let c=0;c<3;c++) {
      col[c]=col[c+4];
      col[4*height+c+4]=col[4*height+c+8]=col[4*height+c];
    }
  }

  // Software path for machines without WebGL 2. Inverse-map pixel centers
  // onto the actual 3D planes. No affine strips, cracks or mirrored backs.
  function paint(out,w,h,board,tex,cover,levels) {
    const {inverse:m,shade,opacity}=board;
    const {width,height,crop}=tex;
    let x0=w,y0=h,x1=0,y1=0;
    for(const u of [-1.18,1.18]) for(const v of [-1.16,1.16]) {
      const {x,y}=spin.projectPoint(board,u,v);
      x0=Math.min(x0,x); x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
    }
    const xStart=Math.max(0,Math.floor(x0)-1),xEnd=Math.min(w,Math.ceil(x1)+1);
    const yStart=Math.max(0,Math.floor(y0)-1),yEnd=Math.min(h,Math.ceil(y1)+1);
    const sx=crop.width*width*.5, sy=crop.height*height*.5;
    const tx=sx+crop.x*width-.5, ty=sy+crop.y*height-.5;
    if (xEnd<=xStart || yEnd<=yStart) return;
    const level=m[1]===0 && m[7]===0;
    const filter=level?null:footprint(board,sx,sy,levels),sum=[0,0,0];
    const col=level?new Float32Array(height*4+12):null;
    for(let x=xStart;x<xEnd;x++) {
      const X=x+.5,dx0=m[6]*X+m[8],ux=m[0]*X+m[2],vx=m[3]*X+m[5];
      const invX=1/dx0,u0=ux*invX;
      if (cover && yStart>=cover[x] && yEnd<=cover[x+w]) continue;
      if (level && Math.abs(u0)>=1.18) continue;
      let texScale=1,limit=height-1,span=1,sharp=0,ready=false;
      if(level) {
        span=Math.abs(m[4]*invX*sy);
        while(span>3 && texScale>1/65536) {span*=.5;texScale*=.5;}
        sharp=clamp((1-span)*5);
        span=Math.max(1,span);
      }
      for(let y=yStart,offset=(yStart*w+x)*4;y<yEnd;y++,offset+=w*4) {
        if (cover && y>=cover[x] && y<cover[x+w]) continue;
        const inv=level?invX:1/(dx0+m[7]*(y+.5)),u=level?u0:(ux+m[1]*(y+.5))*inv,v=(vx+m[4]*(y+.5))*inv;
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
          if (level) {
            if (!ready) {
              const source=texScale===1?levels[0]:reduce(levels,-Math.log2(texScale));
              column(source,(px+.5)*texScale-.5,Math.abs((m[0]-u*m[6])*invX*sx)*texScale,col);
              limit=source.height-1;
              ready=true;
            }
            const Y=clamp((py+.5)*texScale-.5,limit),iy=Y|0,f=Y-iy,g0=1-f;
            let a,b0,c,d;
            if(sharp) {
              const h=f*f*(3-2*f)*sharp+f*(1-sharp);
              a=-.5*f*g0*g0*sharp;d=-.5*g0*f*f*sharp;b0=1-h-d;c=h-a;
            } else {
              const radius=(span-1)*.5;
              a=Math.max(0,radius-f)/span;d=Math.max(0,radius-g0)/span;
              b0=(g0+radius)/span-a;c=(f+radius)/span-d;
            }
            const i=iy*4;
            r=clamp(col[i]*a+col[i+4]*b0+col[i+8]*c+col[i+12]*d,255);
            g=clamp(col[i+1]*a+col[i+5]*b0+col[i+9]*c+col[i+13]*d,255);
            b=clamp(col[i+2]*a+col[i+6]*b0+col[i+10]*c+col[i+14]*d,255);
          } else {
            sum[0]=sum[1]=sum[2]=0;
            if (filter.mix) {
              enlarge(filter.tex,px,py,filter.mix,sum);
            } else if (filter.taps===1 && !filter.other) {
              linear(filter.tex,px,py,1,sum);
            } else {
              const dx=(filter.dx-u*filter.du)*inv,dy=(filter.dy-v*filter.dv)*inv;
              const mid=(filter.taps-1)*.5;
              for (let t=-mid;t<=mid;t++) {
                const X=(px+.5+t*dx)*filter.scale,Y=(py+.5+t*dy)*filter.scale;
                linear(filter.tex,X-.5,Y-.5,filter.weight,sum);
                if(filter.other)linear(filter.other,X*.5-.5,Y*.5-.5,filter.second,sum);
              }
            }
            r=clamp(sum[0],255);g=clamp(sum[1],255);b=clamp(sum[2],255);
          }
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
  // A fully opaque front face occludes the back row. Project a conservative
  // inset inside the rounded corners and exclude only its solid scanlines,
  // including when the camera tilts. Never skip fading panels or AA edges.
  function frontCover(w,h,panels) {
    const spans=new Int32Array(2*w);
    for (const board of panels) {
      if (!board.front || board.opacity!==1)continue;
      const m=board.inverse;
      const corners=[spin.projectPoint(board,-.9,-.93),spin.projectPoint(board,.9,-.93),
        spin.projectPoint(board,.9,.93),spin.projectPoint(board,-.9,.93)];
      const xs=corners.map(p=>p.x);
      const start=Math.max(0,Math.ceil(Math.min(...xs)-.5)),end=Math.min(w,Math.ceil(Math.max(...xs)-.5));
      // Bound both UV derivatives everywhere in the vertical span. The
      // denominator is linear in Y, so it suffices to check its endpoints.
      const dw=Math.abs(m[6])+Math.abs(m[7]);
      const slope=Math.max(Math.abs(m[0])+Math.abs(m[1])+dw,(Math.abs(m[3])+Math.abs(m[4])+dw)/spin.aspect);
      for(let x=start;x<end;x++) {
        const X=x+.5;
        let top=Infinity,bottom=-Infinity;
        for(let i=0;i<4;i++){
          const a=corners[i],b=corners[(i+1)%4];
          if((a.x>X)===(b.x>X))continue;
          const y=a.y+(X-a.x)*(b.y-a.y)/(b.x-a.x);
          top=Math.min(top,y);bottom=Math.max(bottom,y);
        }
        if(top>=bottom)continue;
        const d=m[6]*X+m[8],lo=d+m[7]*top,hi=d+m[7]*bottom;
        if(lo*hi<=0 || slope>.14*Math.min(Math.abs(lo),Math.abs(hi)))continue;
        const from=Math.max(0,Math.ceil(top)),to=Math.min(h,Math.floor(bottom));
        if(to-from>spans[x+w]-spans[x]) {spans[x]=from;spans[x+w]=to;}
      }
    }
    return spans;
  }
  function software(w,h,color,panels,images,pyramids) {
    const out=new Uint8ClampedArray(w*h*4);
    if (color[3]) new Uint32Array(out.buffer).fill(new Uint32Array(Uint8Array.from(color).buffer)[0]);
    const spans=panels.length>1?frontCover(w,h,panels):null;
    for (const board of panels) {
      const tex=images[board.slot];
      let levels=pyramids.get(tex.pixels);
      if(!levels){levels=textureLevels(tex);pyramids.set(tex.pixels,levels);}
      paint(out,w,h,board,tex,board.front?null:spans,levels);
    }
    return out;
  }

  // CEP can display a local file while forbidding texture uploads and pixel
  // reads. In that case preview it with a small projected mesh using drawImage
  // only. The exporter always receives its own decoded buffers from FFmpeg.
  function displayOnly(ctx,width,height,color,panels,images) {
    ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,width,height);
    ctx.imageSmoothingQuality='high';
    if (color[3]) {ctx.fillStyle='rgb('+color.slice(0,3).join(',')+')';ctx.fillRect(0,0,width,height);}
    for (const board of panels) {
      const {source,crop}=images[board.slot];
      const corners=board.corners;
      ctx.save();ctx.beginPath();
      corners.forEach(({x,y},i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));
      ctx.closePath();ctx.clip();ctx.globalAlpha=board.opacity;ctx.fillStyle='#11141e';ctx.fillRect(0,0,width,height);
      if (source) {
        const n=Math.min(12,Math.max(5,Math.ceil(width/160))),pts=[];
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
    const cache=new Map(), pyramids=new WeakMap(), samples=[], captions=caption.create(createCanvas);
    let renderer, failed=false, restricted=false;
    function texture(input,slot,base,card,ratio,useGPU,demo) {
      const projected=base.pickSlot===slot?Math.max(base.pickWidth,base.width):base.width;
      if (demo) {
        const i=slot%4;
        // Repaint the original vector artwork at output size when needed.
        const units=options.illustrate?15:Math.min(240,Math.max(60,Math.ceil(projected*ratio/9)));
        if (!samples[i] || samples[i].width<9*units) samples[i]=art.draw(createCanvas(9*units,16*units),i);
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
      const scale=Math.min(1,1.2*ratio*projected/(width*crop.width),(demo?3840:2048)/Math.max(width,height));
      const w=Math.max(1,Math.ceil(width*scale)),h=Math.max(1,Math.ceil(height*scale));
      if (!entry || entry.width!==w || entry.height!==h) {
        const ctx=createCanvas(w,h).getContext('2d',{willReadFrequently:true});
        ctx.imageSmoothingQuality='high';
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
      const pixels=software(width,height,color,panels,buffers,pyramids);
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
