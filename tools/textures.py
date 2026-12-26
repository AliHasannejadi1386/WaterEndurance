"""Optional build step. Generates periodic multiscale wave slope, density and swell maps."""
import numpy as np
from PIL import Image
from pathlib import Path
art = Path(__file__).resolve().parents[1] / 'public' / 'art'
rng = np.random.default_rng(92)
def norm(a):
    return (a - a.mean()) / a.std()
size=512
y,x=np.mgrid[-size/2:size/2,-size/2:size/2]
def swell(l,h,stretch=1):
    f=np.maximum(0.01,np.hypot((x+y*.22)*stretch,y-x*.22))
    amp=np.exp(-(l/f)**4-(f/h)**2) / f**1.95
    return norm(np.fft.ifft2(np.fft.ifftshift(amp*(rng.normal(size=x.shape)+1j*rng.normal(size=x.shape)))).real)
a=swell(6,96,1.51)
a=norm(a+.2*a*a)
b=norm(swell(3.2,70)+.43*swell(16,190)+.15*swell(80,240))
dy,dx=np.gradient(a)
data=np.stack([norm(dx),norm(dy), b, a],axis=2)
Image.fromarray(np.uint8(np.clip(data*46+128,0,255))).save(art/'swell.png')


