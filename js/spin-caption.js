(function (root,factory) {
  'use strict';
  const api=factory(root.CardSpinPickup || require('./spin-pickup'),root.CardFonts || require('./fonts'));
  if (typeof module==='object' && module.exports) module.exports=api;
  root.CardSpinCaption=api;
}(typeof window==='undefined'?this:window, function (pickup,fonts) {
  'use strict';

  // Lay out at a fixed design width so a smaller preview does not reflow the text.
  const width=1000, pad=68;
  const graphemes=typeof Intl!=='undefined' && Intl.Segmenter?
    new Intl.Segmenter('ja',{granularity:'grapheme'}):null;
  const closing=/^[。、，．！？：；…・」』）】％ーぁぃぅぇぉっゃゅょァィゥェォッャュョ,.!?:;)]/;
  const opening=/[「『（【(]$/;
  function wrap(ctx,text,limit) {
    const lines=[];
    for (const part of text.split(/\r\n?|\n/)) {
      const chars=graphemes?Array.from(graphemes.segment(part),s=>s.segment):Array.from(part);
      if (!chars.length) lines.push('');
      for(let i=0;i<chars.length;) {
        let lo=i+1, hi=chars.length;
        while (lo<hi) {
          const mid=Math.ceil((lo+hi)/2);
          if (ctx.measureText(chars.slice(i,mid).join('')).width<=limit) lo=mid;
          else hi=mid-1;
        }
        let end=lo;
        if (lo<chars.length) {
          if (/[A-Za-z0-9]/.test(chars[end-1]) && /[A-Za-z0-9]/.test(chars[end])) {
            let word=end-1;
            while (word>i && /[A-Za-z0-9]/.test(chars[word-1])) word--;
            if (word>i) end=word;
          }
          while (end>i+1 && (closing.test(chars[end]) || opening.test(chars[end-1]))) end--;
        }
        lines.push(chars.slice(i,end).join('').trimEnd());
        i=end;
        while (i<chars.length && chars[i]===' ') i++;
      }
    }
    return lines;
  }
  function typeset(ctx,settings,maxHeight) {
    const parts=[];
    function add(text,name,weight,size,spacing,color) {
      if (!text.trim()) return;
      parts.push({text:text.trim(),family:fonts.textFamily(name,text,'"Segoe UI",sans-serif'),weight,size,spacing,color});
    }
    add(settings.title,settings.titleFont,700,76,1.32,'#ffffff');
    add(settings.description,settings.descriptionFont,500,47,1.57,'#e2ebf7');
    for(let scale=1;;scale*=.94) {
      const rows=[];
      let y=94;
      for (const part of parts) {
        if (rows.length) y+=21*scale;
        const size=part.size*scale, lineHeight=size*part.spacing;
        const font=part.weight+' '+size+'px '+part.family;
        ctx.font=font;
        for (const text of wrap(ctx,part.text,width-2*pad)) {
          rows.push({font,text,y:y+lineHeight*.5,color:part.color});
          y+=lineHeight;
        }
      }
      const height=y+53;
      if (height<=maxHeight-6 || scale<.08) return {rows,height};
    }
  }
  function round(ctx,x,y,w,h,r) {
    ctx.beginPath();ctx.moveTo(x+r,y);
    ctx.lineTo(x+w-r,y);ctx.quadraticCurveTo(x+w,y,x+w,y+r);
    ctx.lineTo(x+w,y+h-r);ctx.quadraticCurveTo(x+w,y+h,x+w-r,y+h);
    ctx.lineTo(x+r,y+h);ctx.quadraticCurveTo(x,y+h,x,y+h-r);
    ctx.lineTo(x,y+r);ctx.quadraticCurveTo(x,y,x+r,y);ctx.closePath();
  }
  function build(p,createCanvas) {
    const box=pickup.layout(p).box, w=Math.ceil(box.width), unit=w/width;
    const canvas=createCanvas(w,Math.ceil(box.height));
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    const {rows,height}=typeset(ctx,p.spin.pickup,box.height/unit);
    // Crop the cached buffer down to the panel, including its fine border.
    canvas.height=Math.ceil((height+6)*unit);
    ctx.scale(unit,unit);ctx.translate(0,3);
    const backdrop=ctx.createLinearGradient(0,0,width,height);
    backdrop.addColorStop(0,'#23334b');backdrop.addColorStop(1,'#161e30');
    round(ctx,2,0,width-4,height,41);
    ctx.fillStyle=backdrop;ctx.fill();ctx.lineWidth=2;ctx.strokeStyle='#516580';ctx.stroke();
    round(ctx,pad,51,114,9,4.5);
    ctx.fillStyle='#71e4da';ctx.fill();
    ctx.textBaseline='middle';ctx.textAlign='left';
    for (const row of rows) {
      ctx.font=row.font;ctx.fillStyle=row.color;
      ctx.fillText(row.text,pad,row.y);
    }
    return {canvas,ctx,x:Math.round(box.x),y:Math.round(box.y+(box.height-canvas.height)/2)};
  }
  // The encoder consumes straight RGBA. Do not premultiply the glyphs again
  // when the area behind the caption is transparent.
  function blend(dst,dstWidth,src,w,h,x,y,alpha) {
    for(let row=0;row<h;row++) {
      for(let i=4*row*w,j=4*((y+row)*dstWidth+x),end=i+4*w;i<end;i+=4,j+=4) {
        if (!src[i+3]) continue;
        const a=src[i+3]*alpha/255;
        if (a===1 || !dst[j+3]) {
          dst[j]=src[i];dst[j+1]=src[i+1];dst[j+2]=src[i+2];dst[j+3]=Math.round(255*a);
          continue;
        }
        const under=(1-a)*dst[j+3]/255, opacity=a+under;
        for(let k=0;k<3;k++) dst[j+k]=Math.round((src[i+k]*a+dst[j+k]*under)/opacity);
        dst[j+3]=Math.round(opacity*255);
      }
    }
  }
  function create(createCanvas) {
    let current,key;
    function clear() {
      if (current) current.canvas.width=current.canvas.height=1;
      current=key=null;
    }
    function layer(p) {
      const s=p.spin.pickup, id=JSON.stringify([p.width,p.height,s.title,s.description,s.titleFont,s.descriptionFont]);
      if (id!==key) {
        clear();current=build(p,createCanvas);key=id;
      }
      return current;
    }
    function pixels(p) {
      const card=layer(p);
      if (!card.data) card.data=card.ctx.getImageData(0,0,card.canvas.width,card.canvas.height).data;
      return card.data;
    }
    function overlay(ctx,output,p,alpha) {
      if (!pickup.hasText(p)) return;
      const {canvas,x,y}=layer(p);
      const top=Math.round(y+(1-alpha)*canvas.width*.035);
      if (ctx) {
        ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.globalAlpha=alpha;
        ctx.drawImage(canvas,x,top);ctx.restore();
      } else blend(output,p.width,pixels(p),canvas.width,canvas.height,x,top,alpha);
    }
    return {overlay,pixels,clear};
  }
  return {create,typeset,wrap};
}));
