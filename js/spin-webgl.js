(function (root, factory) {
  'use strict';
  const api=factory();
  if (typeof module==='object' && module.exports) module.exports=api;
  root.CardSpinGL=api;
}(typeof window==='undefined'?this:window, function () {
  'use strict';

  // Preserve the homogeneous W coordinate through rasterization. The GPU
  // interpolates UVs perspective-correctly over both triangles of each plane.
  const vertex=[
    '#version 300 es',
    'uniform mat3 matrix;',
    'uniform vec2 size;',
    'uniform float flip;',
    'out vec2 local;',
    'void main(){',
    '  local=vec2((gl_VertexID & 1)==0 ? -1.0:1.0,gl_VertexID<2 ? -1.0:1.0)*vec2(1.18,1.16);',
    '  vec3 q=matrix*vec3(local,1.0);',
    '  gl_Position=vec4((2.0*q.xy/size-q.zz)*vec2(1.,flip),0.,q.z);',
    '}'
  ].join('\n');
  const fragment=[
    '#version 300 es',
    'precision highp float;',
    'in vec2 local;',
    'uniform sampler2D image;',
    'uniform vec4 crop;',
    'uniform float shade;',
    'uniform float opacity;',
    'out vec4 pixel;',
    'void main(){',
    '  vec2 d=(abs(local)-1.0)*vec2(1.,16./9.)+.09;',
    '  float edge=length(max(d,0.))+min(max(d.x,d.y),0.);',
    '  float aa=max(1.e-6,fwidth(edge));',
    '  float a=clamp((.09-edge)/aa+.5,0.,1.);',
    '  float rim=.4*clamp((edge-.078)/aa+.5,0.,1.);',
    '  vec2 uv=crop.xy+(.5+.5*local)*crop.zw;',
    '  vec4 pic=texture(image,uv);',
    '  if(any(lessThan(uv,vec2(0.))) || any(greaterThan(uv,vec2(1.)))) pic.a=0.;',
    '  vec3 col=mix(vec3(17.,20.,30.)/255.,pic.rgb,pic.a)*shade;',
    '  vec2 sd=(abs(local-vec2(0.,.055))-1.)*vec2(1.,16./9.)+.09;',
    '  float soft=length(max(sd,0.))+min(max(sd.x,sd.y),0.)-.09;',
    '  float shadow=(1.-a)*.33*(1.-smoothstep(-.09,.17,soft));',
    '  pixel=opacity*vec4(mix(col,vec3(1.),rim)*a+vec3(.047,.023,.043)*shadow,a+shadow);',
    '}'
  ].join('\n');
  function create(createCanvas) {
    const canvas=createCanvas(1,1);
    const gl=canvas.getContext('webgl2',{alpha:true,premultipliedAlpha:true,antialias:false,depth:false,stencil:false});
    if (!gl || !gl.createShader) throw new Error('WebGL 2 unavailable');
    const program=gl.createProgram(), textures=new Map();
    function shader(type,src) {
      const handle=gl.createShader(type);
      gl.shaderSource(handle,src);gl.compileShader(handle);
      if (!gl.getShaderParameter(handle,gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(handle));
      gl.attachShader(program,handle);gl.deleteShader(handle);
    }
    shader(gl.VERTEX_SHADER,vertex);shader(gl.FRAGMENT_SHADER,fragment);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const uniforms={};
    for(const name of ['matrix','size','flip','crop','shade','opacity']) uniforms[name]=gl.getUniformLocation(program,name);
    gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    const max=gl.getParameter(gl.MAX_TEXTURE_SIZE);
    function upload(slot,input) {
      const {width,height,source,pixels,token}=input;
      if (width>max || height>max) throw new Error('Texture exceeds GPU limit');
      let entry=textures.get(slot);
      if (!entry) {
        entry={handle:gl.createTexture()};textures.set(slot,entry);
        gl.bindTexture(gl.TEXTURE_2D,entry.handle);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      } else gl.bindTexture(gl.TEXTURE_2D,entry.handle);
      if (source && source===entry.source && width===entry.width && height===entry.height &&
          (!source.videoWidth || (token!==undefined && token===entry.token &&
          Math.abs(source.currentTime-entry.time)<=.08))) return;
      if (pixels && pixels===entry.pixels) return;
      if (source) gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);
      else if (entry.width===width && entry.height===height) {
        gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
      } else gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,width,height,0,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
      gl.generateMipmap(gl.TEXTURE_2D);
      Object.assign(entry,{source,pixels,width,height,token,time:source && source.currentTime});
    }
    function render(w,h,color,panels,images,ctx) {
      if (gl.isContextLost()) throw new Error('GPU context lost');
      if (canvas.width!==w || canvas.height!==h) {canvas.width=w;canvas.height=h;}
      gl.viewport(0,0,w,h);
      gl.clearColor(...color.map(x=>x/255));gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(uniforms.size,w,h);gl.uniform1f(uniforms.flip,ctx?-1:1);
      for(const [i,entry] of textures)if (!images[i]) {gl.deleteTexture(entry.handle);textures.delete(i);}
      images.forEach((image,i)=>upload(i,image));
      for(const {matrix:m,shade,slot,opacity=1} of panels) {
        const {crop}=images[slot];
        gl.bindTexture(gl.TEXTURE_2D,textures.get(slot).handle);
        gl.uniform4f(uniforms.crop,crop.x,crop.y,crop.width,crop.height);
        gl.uniform1f(uniforms.shade,shade);gl.uniform1f(uniforms.opacity,opacity);
        gl.uniformMatrix3fv(uniforms.matrix,false,[m[0],m[3],m[6],m[1],m[4],m[7],m[2],m[5],m[8]]);
        gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
      }
      if (gl.getError()!==gl.NO_ERROR) throw new Error('GPU rendering failed');
      if (ctx) {
        ctx.save();ctx.setTransform(1,0,0,1,0,0);
        ctx.clearRect(0,0,w,h);ctx.drawImage(canvas,0,0);ctx.restore();
        return;
      }
      // The MOV encoder expects top-down rows and straight (not premultiplied) alpha.
      const data=new Uint8Array(w*h*4);
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,data);
      if (gl.isContextLost() || gl.getError()!==gl.NO_ERROR) throw new Error('GPU readback failed');
      if (!color[3]) for (let j=3;j<data.length;j+=4) {
        const a=data[j];if (!a || a===255)continue;
        for(let k=j-3;k<j;k++) data[k]=Math.min(255,Math.round(data[k]*255/a));
      }
      return data;
    }
    function dispose() {
      for(const entry of textures.values()) gl.deleteTexture(entry.handle);
      textures.clear();gl.deleteProgram(program);
      const ext=gl.getExtension('WEBGL_lose_context');
      if (ext) ext.loseContext();
      canvas.width=canvas.height=1;
    }
    return {render,dispose};
  }
  return {create};
}));
