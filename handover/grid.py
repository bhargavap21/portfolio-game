import sys,glob
from PIL import Image
d,cols=sys.argv[1],int(sys.argv[2]); f=sorted(glob.glob(d+"/[0-9]*.png")); im=[Image.open(x).convert("RGB") for x in f]
w,h=im[0].size; r=(len(im)+cols-1)//cols; o=Image.new("RGB",(w*cols,h*r))
for i,x in enumerate(im): o.paste(x,(i%cols*w,i//cols*h))
o.save(d+"/grid.jpg",quality=88)
