import sys
from fontTools.ttLib import TTFont
from fontTools import subset
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.boundsPen import BoundsPen
for w in('400','700'):
    f=TTFont(f'node_modules/@fontsource/b612/files/b612-latin-{w}-normal.woff2'); c=f.getBestCmap(); gs=f.getGlyphSet(); 
    def b(n): p=BoundsPen(gs); gs[n].draw(p); return p.bounds
    mac=c.get(0xaf); print(w,'macron',mac,b(mac) if mac else None,'dieresis',b(c[0xe4]))
    order=f.getGlyphOrder(); xh=b(c[ord('x')])[3]; capB=b(c[ord('H')])[3]; add={}
    m=b(mac); th=m[3]-m[1]; gap=b(c[0xe4])[3]-xh
    for ch,u in zip('aeiouAEIOU',(0x101,0x113,0x12b,0x14d,0x16b,0x100,0x112,0x12a,0x14c,0x16a)):
        base=c[0x131] if ch=='i' and 0x131 in c else c[ord(ch)]; bb=b(base); wd=min(m[2]-m[0],(bb[2]-bb[0])*1.05) if ch in 'iI' else (bb[2]-bb[0])*.74
        if ch in 'iI': wd=max(wd,(b(c[ord('n')])[2]-b(c[ord('n')])[0])*.62)
        cx=(bb[0]+bb[2])/2; y=(xh if ch.islower() else capB)+gap*.42; t=max(th,gap*.3)
        p=TTGlyphPen(gs); from fontTools.pens.recordingPen import DecomposingRecordingPen
        r=DecomposingRecordingPen(gs); gs[base].draw(r); r.replay(p)
        x0,x1=round(cx-wd/2),round(cx+wd/2); y0,y1=round(y),round(y+t); p.moveTo((x0,y0)); p.lineTo((x0,y1)); p.lineTo((x1,y1)); p.lineTo((x1,y0)); p.closePath(); add[u]=(ch+'macron',p.glyph(),f['hmtx'][base])
    names=[]
    for u,(n,g,h) in add.items(): f['glyf'][n]=g; f['hmtx'][n]=h; names.append((u,n))
    f['maxp'].numGlyphs=len(f.getGlyphOrder())
    for t in f['cmap'].tables:
        if t.isUnicode():
            for u,n in names: t.cmap[u]=n
    for t in('fpgm','prep','cvt ','GDEF','GPOS','GSUB','gasp','hdmx','VDMX','LTSH','DSIG','kern'):
        if t in f: del f[t]
    for g in f['glyf'].glyphs.values():
        if hasattr(g,'program') : g.removeHinting()
    for r in f['name'].names:
        if r.nameID in(1,4,16): r.string='Planes Live Cockpit'
        if r.nameID==6: r.string='PlanesLiveCockpit'
    f.flavor='woff2'; f.save(f'ref/pl{w}.woff2')
