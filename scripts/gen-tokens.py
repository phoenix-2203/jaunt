import math
def oklch_to_hex(L,C,h):
    a=C*math.cos(math.radians(h)); b=C*math.sin(math.radians(h))
    l_=L+0.3963377774*a+0.2158037573*b; m_=L-0.1055613458*a-0.0638541728*b; s_=L-0.0894841775*a-1.2914855480*b
    l,m,s=l_**3,m_**3,s_**3
    r=4.0767416621*l-3.3077115913*m+0.2309699292*s; g=-1.2684380046*l+2.6097574011*m-0.3413193965*s; bb=-0.0041960863*l-0.7034186147*m+1.7076147010*s
    def enc(x):
        x=max(0,min(1,x)); return 12.92*x if x<=0.0031308 else 1.055*x**(1/2.4)-0.055
    return "#%02x%02x%02x"%tuple(round(enc(v)*255) for v in (r,g,bb))
steps=[25,50,100,150,200,300,400,500,600,700,800,900,950,990]
Ls  =[0.985,0.97,0.94,0.905,0.865,0.78,0.69,0.6,0.51,0.42,0.33,0.25,0.2,0.155]
ramps={ # hue, peak chroma, lightness where chroma peaks
 "ink":(228,None,None),"obsidian":(168,None,None),"champagne":(84,0.10,0.8),"green":(150,0.21,0.75),"blue":(262,0.19,0.56),"red":(27,0.19,0.58),"amber":(78,0.16,0.78)}
out=[]
for name,(h,cmax,Lp) in ramps.items():
    for s,L in zip(steps,Ls):
        # chroma peaks at Lp and eases towards white and black
        if name == "ink":
            # petrol blue-black: chroma grows as it darkens, so the darks glow instead of going grey
            c = 0.012 if L > 0.9 else 0.018 if L > 0.6 else 0.03 if L > 0.4 else 0.045 if L > 0.22 else 0.05
        elif name == "obsidian":
            # the dark mode's neutrals: near-black with a faint bottle-green cast, warm ivory at the top
            c = 0.008 if L > 0.9 else 0.01 if L > 0.4 else 0.014
        else:
            c = cmax*max(0.08, 1-abs(L-Lp)/0.55)
        out.append(f"  --{name}-{s}: {oklch_to_hex(L,c,h)};")
print("\n".join(out))
