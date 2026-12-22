(function(root, factory) {
  const api=factory();
  if (typeof module==='object' && module.exports) module.exports=api;
  root.CardTimeNumerals=api;
}(typeof window!=='undefined'?window:this, function() {
  'use strict';
  // A compact, high-contrast clock face for the default style. Coordinates
  // are in one common em with a baseline at 152. The paths contain no font
  // dependencies, so the same date retains its shape on a second PC.
  // Each entry contains the ink width, top, bottom and closed contours.
  const face={
    '0':[92,13,154,
      'M46 13 C75 13 92 41 92 84 C92 126 75 154 46 154 C17 154 0 126 0 84 C0 41 17 13 46 13 Z '+
      'M46 17 C29 17 26 37 26 84 C26 132 29 150 46 150 C62 150 66 132 66 84 C66 37 62 17 46 17 Z'],
    '1':[66,14,152,
      'M0 20 C17 20 32 19 43 14 L46 15 L46 147 L66 147 L66 152 L0 152 L0 147 L20 147 L20 24 L0 24 Z'],
    '2':[91,14,152,
      'M0 138 C19 121 57 86 61 57 C65 29 56 21 43 21 C28 21 13 31 12 46 C29 45 33 64 21 69 C10 74 2 66 3 55 '+
      'C4 30 21 14 50 14 C76 14 90 26 90 48 C90 76 48 96 14 131 L74 131 C82 131 83 128 85 108 L91 108 L88 152 L0 152 Z'],
    '3':[88,13,155,
      'M12 33 C28 31 37 50 22 57 C8 62 1 51 4 40 C8 21 25 13 45 13 C70 13 84 27 84 44 '+
      'C84 61 72 74 49 78 C76 81 88 93 88 114 C88 139 68 155 39 155 C19 155 1 144 0 128 '+
      'C0 111 20 109 25 122 C29 131 21 139 14 138 C19 145 28 150 39 150 C54 150 60 138 60 114 '+
      'C60 92 53 81 32 81 L25 81 L25 76 L34 76 C53 76 57 65 57 44 C57 24 51 18 39 18 Q21 18 12 33 Z'],
    '4':[99,14,152,
      'M0 107 L61 14 L78 14 L78 105 L99 105 L99 112 L78 112 L78 147 L95 147 L95 152 L32 152 L32 147 L52 147 L52 112 L0 112 Z '+
      'M8 105 L52 105 L52 38 Z'],
    '5':[87,15,155,
      'M9 15 L84 15 L78 37 L14 37 L12 79 Q24 68 43 68 C72 68 87 85 87 109 C87 137 68 155 39 155 '+
      'C13 155 0 141 0 128 C0 110 27 110 27 128 Q27 141 13 141 Q23 150 37 150 C53 150 59 138 59 110 '+
      'C59 85 53 74 38 74 Q21 74 9 89 L5 87 Z'],
    '6':[93,10,154,
      'M80 10 L80 15 C45 21 29 46 27 87 Q37 72 55 72 C79 72 93 88 93 111 C93 136 76 154 48 154 '+
      'C16 154 0 130 0 94 C0 51 30 14 80 10 Z M27 103 C27 138 33 150 48 150 C62 150 66 136 66 112 '+
      'C66 88 62 78 49 78 C37 78 27 91 27 103 Z'],
    '7':[90,15,154,
      'M3 15 L90 15 L90 20 C61 69 52 100 52 137 C52 161 22 159 22 140 C22 112 49 75 75 37 L20 37 Q7 37 5 63 L0 63 Z'],
    '8':[91,13,155,
      'M27 81 Q2 70 2 48 C2 26 19 13 45 13 C70 13 86 26 86 43 Q86 61 62 72 Q91 86 91 112 C91 137 71 155 43 155 '+
      'C16 155 0 140 0 119 Q0 96 27 81 Z M56 69 Q68 61 68 42 C68 24 59 17 44 17 C29 17 21 27 21 39 C21 53 32 58 56 69 Z '+
      'M33 84 C24 90 20 102 20 119 C20 139 28 151 45 151 C63 151 72 139 72 122 C72 107 60 98 33 84 Z'],
    '9':[93,13,159,
      'M10 159 L10 154 C47 148 63 124 66 85 Q55 99 37 99 C13 99 0 81 0 57 C0 31 18 13 46 13 '+
      'C77 13 93 37 93 73 C93 120 62 155 10 159 Z M66 67 C66 31 61 17 45 17 C31 17 26 31 26 56 '+
      'C26 83 31 92 45 92 C59 92 66 79 66 67 Z'],
    A:[120,14,152,
      'M0 147 Q17 147 20 136 L58 14 L72 14 L116 147 L120 147 L120 152 L68 152 L68 147 L87 147 L72 101 L36 101 '+
      'L26 136 Q23 147 43 147 L43 152 L0 152 Z M38 96 L71 96 L54 44 Z'],
    M:[158,16,152,
      'M0 16 L49 16 L79 107 L112 16 L158 16 L158 21 L140 21 L140 147 L158 147 L158 152 L93 152 L93 147 L113 147 '+
      'L113 29 L69 152 L66 152 L24 28 L24 134 Q24 147 44 147 L44 152 L0 152 L0 147 Q18 147 18 134 L18 25 Q18 21 0 21 Z'],
    P:[110,16,152,
      'M0 16 L60 16 C92 16 110 29 110 53 C110 79 89 91 57 91 L46 91 L46 147 L67 147 L67 152 L0 152 L0 147 L19 147 L19 21 L0 21 Z '+
      'M46 21 L46 86 L56 86 C76 86 81 75 81 53 C81 32 76 21 56 21 Z'],
    ':':[26,66,154,
      'M13 66 C30 66 30 92 13 92 C-4 92 -4 66 13 66 Z M13 128 C30 128 30 154 13 154 C-4 154 -4 128 13 128 Z'],
    '.':[26,128,154,'M13 128 C30 128 30 154 13 154 C-4 154 -4 128 13 128 Z'],
    '/':[65,8,165,'M0 165 L57 8 L65 8 L8 165 Z'],
    '-':[60,87,100,'M0 87 L60 87 L60 100 L0 100 Z'],
    '月':[147,0,171,
      'M41 3 Q58 4 74 13 L109 13 L119 2 Q121 -1 126 1 L145 15 Q149 19 140 24 L143 143 Q145 167 116 169 Q111 169 111 163 '+
      'Q110 153 83 145 L84 142 L111 144 Q116 145 116 139 L115 97 L66 97 Q63 150 1 171 L0 168 Q41 148 41 85 Z '+
      'M68 18 L67 54 L115 54 L114 18 Z M67 59 L66 92 L115 92 L115 59 Z'],
    '日':[119,6,168,
      'M3 8 Q17 9 34 19 L83 19 L94 7 Q96 4 100 7 L117 21 Q122 25 113 31 L116 154 C117 168 90 173 89 164 L89 149 L30 149 L30 156 '+
      'C30 168 1 174 1 164 Z M31 25 L31 81 L88 81 L87 25 Z M31 87 L30 143 L89 143 L88 87 Z'],
    '年':[166,0,174,
      'M42 0 L77 9 Q81 13 69 16 L58 31 L120 31 L135 13 L159 32 L157 37 L108 37 L108 75 L121 75 L134 60 L154 76 L153 81 L108 81 '+
      'L108 121 L130 121 L145 104 L166 122 L165 127 L108 127 L109 162 C109 173 82 177 82 169 L83 127 L3 127 L1 121 L35 121 L35 65 '+
      'L63 75 L83 75 L83 37 L53 37 Q30 64 2 75 L0 72 Q29 46 42 0 Z M60 81 L60 121 L83 121 L83 81 Z']
  };
  // A tiny fixed subset of path commands works in both CEP Canvas and the
  // headless renderer without a global Path2D or loading any external fonts.
  const methods={M:'moveTo',L:'lineTo',Q:'quadraticCurveTo',C:'bezierCurveTo',Z:'closePath'};
  for(const glyph of Object.values(face)) {
    glyph[3]=glyph[3].match(/[MLQCZ][^MLQCZ]*/g).map(part=>{
      const args=part.slice(1).trim();
      return [methods[part[0]],args?args.split(' ').map(Number):[]];
    });
  }
  function spacing(a,b) {
    if(b==='月')return -7;
    if(a==='月'||b==='日')return 19;
    if(/[年月日]/.test(a+b))return 9;
    if(a==='1' || b==='1')return 8;
    return /[AMP:]/.test(a+b)?2:3;
  }
  function measure(text) {
    if(!/^[0-9年月日AMP:./ -]+$/.test(text))return null;
    let width=0,top=Infinity,bottom=-Infinity;
    const ink=[];
    for(const [i,ch] of Array.from(text).entries()) {
      if(ch===' '){width+=43;continue;}
      const [w,start,end,path]=face[ch];
      if(i)width+=spacing(text[i-1],ch);
      ink.push({x:width,path});
      width+=w;top=Math.min(top,start);bottom=Math.max(bottom,end);
    }
    function paint(c,fill) {
      c.beginPath();
      for(const glyph of ink) {
        c.save();c.translate(glyph.x,-top);
        for(const [method,args] of glyph.path)c[method](...args);
        c.restore();
      }
      if(fill)c.fill('evenodd');else c.stroke();
    }
    return {width,height:bottom-top,paint};
  }
  return {measure};
}));
