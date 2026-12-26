# Rebuilds every .m4a in this folder from its source recording (macOS: ffmpeg with aac_at; Python with numpy and scipy).
# Run it from a work folder that holds: c172p/ and A320-family/ (git checkouts at the commits in README.md)
# and freesound/<anything><sound id>.mp3 (the "HQ preview" files). It is not part of the game.
# Cuts, dewarps, loops, filters, normalises and encodes every shipped sound.
# Loop files hold [PAD of loop tail][loop][PAD of loop head]: any decoder delay below PAD still gives a seamless loop of exactly L seconds.
import sys,os,json,subprocess,numpy as np
from scipy.signal import butter,sosfiltfilt,resample_poly,savgol_filter,stft
import glob
SR=44100; PAD=0.15; OUT=os.path.dirname(os.path.abspath(__file__)); os.makedirs('wav',exist_ok=True)
CP='c172p/Sounds/'; A3='A320-family/Sounds/'
def load(f,sr=44100,ch=1):
    b=subprocess.run(['ffmpeg','-v','error','-i',f,'-ac',str(ch),'-ar',str(sr),'-f','f32le','-'],stdin=subprocess.DEVNULL,capture_output=True).stdout
    return np.frombuffer(b,np.float32).copy()
def src(k): return k if '/' in k else glob.glob(f'freesound/*{k}*.mp3')[0]
# name: (source, search from, to, seconds, options)
L={
 'c172-idle':('443290',11.1,17.3,5.6,dict(rpm=730)),
 'c172-low':('443290',160,199,13,dict(rpm=1270)),
 'c172-mid':('446389',476,487,9.5,dict(rpm=2036)),
 'c172-cruise':('444354',206,237,13,dict(rpm=2408)),
 'c172-power':('444354',84,122,13,dict(rpm=2520)),
 'c172-prop-ext':('789390',0.05,5.8,4.6,dict(rpm=2250)),
 'c172-fly-ext':('737571',0.02,3.98,3.3,dict(rpm=2250)),
 'c172-crank':('443290',2.3,6.6,3.2,{}),
 'c172-flaps':(CP+'flaps-motor.wav',0.1,6.5,4.5,{}),
 'c172-stall':(CP+'stall2.wav',0.05,3.0,2.2,{}),
 'gyro':(CP+'gyro.wav',0,2.0,1.6,{}),
 'a320-idle-in':('494824',95,142,14,{}),
 'a320-takeoff-in':('494824',200,226,13,{}),
 'a320-climb-in':('494824',250,304,14,{}),
 'a320-reverse-in':('825409',16.5,32.5,11,{}),
 'a320-idle-ext':('817123',52,112,14,{}),
 'a320-takeoff-ext':('868153',18.5,26.6,6.2,dict(xf=1.2)),
 'a320-apu':('704945',45,98,7,dict(hp=90)),
 'a320-flaps':('249439',39,51.5,6,dict(hp=220)),
 'a320-gear-wind':('787789',50.5,61.8,8,dict(hp=60)),
 'air':('873198',150,420,14,dict(st=1)),
 'air-hiss':('437900',7,29,13,{}),
 'roll-asphalt':(CP+'tires-rolling-asphalt.wav',0,6.89,5.5,{}),
 'roll-grass':(CP+'tires-rolling-gravel.wav',0,4.9,3.8,{}),
 'brake':('71739',4.8,7.6,2.0,dict(hp=500)),
 'rain':('342461',5,90,14,dict(st=1,hp=150)),
 'radio-static':('50750',1.6,5.5,3,dict(hp=250)),
 # accidents and cabin
 'fire':('483323',36,73,9,dict(hp=40)),
 'siren':('619087',7.5,21.5,9,dict(hp=200,xf=1.0)),
 'cabin-murmur':('473586',1,36,12,dict(hp=80)),
 'cabin-panic':('491405',29.5,37,5.5,dict(hp=80,xf=1.0)),
 'cabin-run':('361172',8.5,16.5,6,dict(hp=50)),
 'cabin-cart':('850695',5,12.5,5,dict(hp=80)),
}
# one-shots: (source, from, to, options) with fades in/out in seconds
O={
 'c172-catch':('443290',9.35,11.1,dict(fi=.05,fo=.7)),
 'c172-cut':(CP+'engine-cut.wav',0,3.7,dict(fo=.3)),
 'c172-touch':('446389',597.1,598.7,dict(fi=.004,fo=1.0)),
 'a320-start':('704945',18.7,34.7,dict(fi=1.2,fo=3)),
 'a320-shutdown':('704945',102.9,118.4,dict(fi=.4,fo=4)),
 'a320-touch':('457530',418.5,419.7,dict(fi=.004,fo=.7)),
 'a320-gear-door':('249439',67.25,68.5,dict(fi=.004,fo=.9)),
 'a320-gear-lock':('249439',70.3,71.3,dict(fi=.004,fo=.7)),
 'tyre-chirp':('104026',0.22,1.0,dict(fi=.004,fo=.45,hp=300)),
 'thunder-near':('446753',1.0,15,dict(fi=.003,fo=5)),
 'thunder-far':(A3+'Effects/thunder1.wav',1.0,13.5,dict(fi=.8,fo=4)),
 'crash':(CP+'crash.wav',0,3.45,dict(fi=.002,fo=.4)),
 'click-1':(A3+'Cockpit/switch.wav',0.012,.12,dict(fi=.001,fo=.04)),
 'click-2':(A3+'Cockpit/button3.wav',0,.039,dict(fi=.001,fo=.01)),
 'click-3':(CP+'click2.wav',0.012,.15,dict(fi=.001,fo=.05)),
 'flap-lever':(CP+'flaps-click.wav',0,.5,dict(fi=.001,fo=.3)),
 'chime':('670297',.27,1.28,dict(fi=.002,fo=.1)),
 # accidents and cabin
 'boom-far':('156500',0,9,dict(fi=.004,fo=4)),
 'boom-near':('482993',0,3.7,dict(fi=.002,fo=1.2)),
 'metal-crash':('587443',10.6,13.4,dict(fi=.004,fo=.8,hp=60)),
 'metal-crash-2':('587443',0,1.6,dict(fi=.002,fo=.5,hp=60)),
 'call-chime':('879806',0,2.1,dict(fi=.002,fo=.4)),
 'belt-1':('384406',5.35,6.4,dict(fi=.004,fo=.3,hp=120)),
 'belt-2':('384406',.45,1.45,dict(fi=.004,fo=.3,hp=120)),
 'lav-flush':('516031',4.4,9.8,dict(fi=.2,fo=1.2,hp=80)),
 'lav-door':('724102',.75,1.75,dict(fi=.05,fo=.4,hp=350)),
 'slide-inflate':('457294',5.6,17,dict(fi=.05,fo=4,hp=60,pk=.71)),
 'mask-click':('150501',0,.75,dict(fi=.001,fo=.3)),
}
# loops made of many short overlapping pieces (0.25 to 0.7 s) of the loud parts of a recording: a sound that goes on, from one that does not
G={ 'scrape':('147069',[(.2,1.3),(3.1,3.9),(6.4,7.1),(10.2,11.2),(29.1,30.4)],6.0) }
# tones that loop as they are (whole pattern = one period)
T={ 'a320-cricket':A3+'Cockpit/cricket.wav','a320-cavalry':A3+'Cockpit/cavalry-charge-loop.wav','c172-ap-off':CP+'kap140-disengage.wav' }
def filt(x,hp=0,lp=0):
    if hp: x=sosfiltfilt(butter(3,hp,'hp',fs=SR,output='sos'),x,axis=0)
    if lp: x=sosfiltfilt(butter(3,lp,'lp',fs=SR,output='sos'),x,axis=0)
    return x
def rd(k,ch):
    f=src(k); x=load(f,SR,ch); return x.reshape(-1,ch).astype(np.float64)
def track(m,rpm):
    """firing frequency per 0.1 s (harmonic sum near rpm/30)"""
    y=resample_poly(m,1,20); fs=SR/20; n=int(fs*.8); h=int(fs*.1); f0=rpm/30; c=f0*np.linspace(.88,1.12,241); w=np.hanning(n); o=[]
    yy=np.pad(y,n//2,'reflect'); nf=16384
    for i in range(0,len(y),h):
        s=np.log(np.abs(np.fft.rfft(yy[i:i+n]*w,nf))+1e-4)
        o.append(c[sum(np.interp(c*k,np.arange(len(s))*fs/nf,s)*(1 if k<5 else .6) for k in (1,2,3,4,5,6)).argmax()])
    o=np.array(o); med=np.array([np.median(o[max(0,i-5):i+6]) for i in range(len(o))]); k=min(len(med)//2*2-1,15)
    return savgol_filter(med,k,2) if k>3 else med
def dewarp(x,rpm):
    f=track(x.mean(1),rpm); ref=np.median(f); t=np.arange(len(x))/SR
    ph=np.cumsum(np.interp(t,np.arange(len(f))*.1,f))/SR; want=np.arange(0,ph[-1]-ph[0],ref/SR)+ph[0]; pos=np.interp(want,ph,np.arange(len(x)))
    up=resample_poly(x,4,1,axis=0); g=np.arange(len(up))/4
    return np.stack([np.interp(pos,g,up[:,c]) for c in range(x.shape[1])],1),ref*30,(f.min()*30,f.max()*30)
def steady(m,n):
    """start of the most constant n-sample window: no voices, bumps or level slopes"""
    F,t,Z=stft(m,SR,nperseg=4096,noverlap=2048); P=20*np.log10(np.abs(Z)+1e-7)
    ed=[60,150,300,600,1000,1700,3000,6000,12000]; B=np.stack([P[(F>=a)&(F<b)].mean(0) for a,b in zip(ed,ed[1:])]); w=int(n/2048); best=(1e9,0)
    for i in range(0,max(1,B.shape[1]-w),4):
        q=B[:,i:i+w]; q=q-q.mean(1,keepdims=True); s=q.std(1).mean()+.35*np.abs(q).max(1).mean()+abs(q[:,:w//2].mean()-q[:,w//2:].mean())
        best=min(best,(s,i))
    return best[1]*2048,best[0]
def loop(x,Lsec,xf):
    n=int(Lsec*SR); f=int(xf*SR); m=x.mean(1)
    # slide the loop end up to +/-60 ms so that head and tail line up in phase
    a=m[:f]; hi=min(len(m)-f,n+int(.06*SR)); lo=n-int(.06*SR); seg=m[lo:hi+f]
    c=np.correlate(seg,a,'valid'); e=np.sqrt(np.convolve(seg**2,np.ones(f),'valid'))+1e-9; r=c/e/np.sqrt((a**2).sum()+1e-12); j=r.argmax(); n=lo+j; r=max(0,r[j])
    k=np.linspace(0,1,f)[:,None]; k=.5-.5*np.cos(np.pi*k); g=1/np.sqrt(k**2+(1-k)**2+2*r*k*(1-k))
    y=x[:n].copy(); y[:f]=(x[:f]*k+x[n:n+f]*(1-k))*g
    return y,r
def norm(y,rms,pk):
    y=y-y.mean(0); g=min(10**(rms/20)/np.sqrt(np.mean(y**2)),pk/np.abs(y).max()); return y*g
def enc(name,y,kb):
    w=f'wav/{name}.f32'; y.astype(np.float32).tofile(w); ch=y.shape[1]
    subprocess.run(['ffmpeg','-y','-v','error','-f','f32le','-ar',str(SR),'-ac',str(ch),'-i',w,'-c:a','aac_at','-b:a',f'{kb}k','-map_metadata','-1','-movflags','+faststart',f'{OUT}/{name}.m4a'],check=True)
    np.save(f'wav/{name}.npy',y); return os.path.getsize(f'{OUT}/{name}.m4a')
only=set(sys.argv[1:]); man=json.load(open('man.json')) if os.path.exists('man.json') else {}
for name,(k,s,e,sec,o) in L.items():
    if only and name not in only: continue
    ch=2 if o.get('st') else 1; x=rd(k,ch)[int(s*SR):int(e*SR)]; xf=o.get('xf',.6 if sec>4 else .35); info={}
    if '/' not in k or o.get('hp'): x=filt(x,o.get('hp',18))
    if 'rpm' in o: x,ref,rng=dewarp(x,o['rpm']); info=dict(ref=round(ref,1),was=[round(v) for v in rng])
    need=int((sec+xf+.07)*SR); 
    if len(x)<need: sec=len(x)/SR-xf-.07; need=len(x)
    i,sc=steady(x.mean(1),need); i=min(i,len(x)-need); y,r=loop(x[i:i+need],sec,xf); y=norm(y,-20,.89)
    p=int(PAD*SR); f=np.concatenate([y[-p:],y,y[:p]]); 
    seam=np.abs(y[0]-y[-1]).max(); typ=np.percentile(np.abs(np.diff(y,axis=0)),99.9)
    man[name]=dict(kind='loop',len=len(y)/SR,at=round(s+i/SR,2),src=k,steady=round(sc,2),corr=round(float(r),2),seam=round(float(seam),4),p999step=round(float(typ),4),rms=round(20*np.log10(np.sqrt(np.mean(y**2))),1),peak=round(float(np.abs(y).max()),2),bytes=enc(name,f,160 if ch==2 else 96),**info)
    print(name,man[name],flush=True)
for name,kk in T.items():
    if only and name not in only: continue
    y=norm(rd(kk,1),-14,.7)
    k=66; y[:k]*=np.linspace(0,1,k)[:,None]; y[-k:]*=np.linspace(1,0,k)[:,None]   # 1.5 ms ramps: the pattern itself has no seam to match
    p=int(PAD*SR); man[name]=dict(kind='loop',len=len(y)/SR,at=0,src=kk,seam=round(float(abs(y[0]-y[-1]).max()),4),bytes=enc(name,np.concatenate([y[-p:],y,y[:p]]),80)); print(name,man[name])
for name,(k,parts,sec) in G.items():
    if only and name not in only: continue
    x=filt(rd(k,1),70)[:,0]; n=int(sec*SR); y=np.zeros(n); rng=np.random.default_rng(7)
    for i in range(int(sec*13)):
        a,b=parts[i%len(parts)]; g=int(rng.uniform(.25,.7)*SR); at=int(rng.uniform(a,max(a+.01,b-g/SR))*SR); q=x[at:at+g]*np.hanning(g); q=q/(np.sqrt(np.mean(q**2))+1e-3)*rng.uniform(.4,1); y[(np.arange(g)+int(rng.uniform(0,n)))%n]+=q
    y=norm(y[:,None],-20,.89); p=int(PAD*SR); man[name]=dict(kind='loop',len=n/SR,at=0,src=k,bytes=enc(name,np.concatenate([y[-p:],y,y[:p]]),96)); print(name,man[name],flush=True)
for name,(k,s,e,o) in O.items():
    if only and name not in only: continue
    x=rd(k,1)[int(s*SR):int(e*SR)]
    if len(x)>8000: x=filt(x,o.get('hp',18))
    fi,fo=int(o['fi']*SR) if 'fi' in o else 44,int(o['fo']*SR); x[:fi]*=np.linspace(0,1,fi)[:,None]; x[-fo:]*=(np.cos(np.linspace(0,np.pi,fo))*.5+.5)[:,None]
    x*=o.get('pk',.89)/np.abs(x).max(); man[name]=dict(kind='shot',len=round(len(x)/SR,3),at=s,src=k,rms=round(20*np.log10(np.sqrt(np.mean(x**2))),1),bytes=enc(name,np.concatenate([x,np.zeros((2048,1))]),96)); print(name,man[name],flush=True)
json.dump(man,open('man.json','w'),indent=1); print('TOTAL',sum(v['bytes'] for v in man.values()))
