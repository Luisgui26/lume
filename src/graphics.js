import { OPS, Util } from 'pdfjs-dist'

function regions(ops, viewport, lines) {
  const {width,height} = viewport
  const stack = []
  const boxes = []
  let matrix = viewport.transform
  const transform = m => Util.transform(matrix,m)
  function add(m, bounds = [0,0,1,1], vector = false, raw) {
    const [x,y,r,b] = bounds
    const points = [[x,y],[r,b],[x,b],[r,y]].map(([u,v]) =>
      [m[0]*u+m[2]*v+m[4],m[1]*u+m[3]*v+m[5]])
    const xs = points.map(p => p[0]), ys = points.map(p => p[1])
    let left = Math.min(...xs), right = Math.max(...xs)
    let top = Math.min(...ys), bottom = Math.max(...ys)
    if (![left,right,top,bottom].every(Number.isFinite) || left < -2 || top < -2 ||
        right > width+2 || bottom > height+2 ||
        (lines.length && (right-left)*(bottom-top) > width*height*.83)) return
    if (m[1] || m[2] || m[0]<=0 || m[3]>=0) raw = null
    for (let i = boxes.length-1; i>=0; i--) {
      const box = boxes[i]
      const gap = vector || box.vector ? 6 : 0
      if (box.right+gap < left || right+gap < box.left || box.bottom+gap < top || bottom+gap < box.top) continue
      left = Math.min(left,box.left)
      right = Math.max(right,box.right)
      top = Math.min(top,box.top)
      bottom = Math.max(bottom,box.bottom)
      vector ||= box.vector
      raw = null
      boxes.splice(i,1)
    }
    boxes.push({left,right,top,bottom,vector,raw})
  }
  for (let i=0; i<ops.fnArray.length; i++) {
    const args = ops.argsArray[i]
    switch (ops.fnArray[i]) {
      case OPS.save:
      case OPS.beginGroup:
        stack.push(matrix)
        break
      case OPS.paintFormXObjectBegin:
        stack.push(matrix)
        if (args[0]) matrix = transform(args[0])
        break
      case OPS.restore:
      case OPS.endGroup:
      case OPS.paintFormXObjectEnd:
        matrix = stack.pop() ?? viewport.transform
        break
      case OPS.transform:
        matrix = transform(args)
        break
      case OPS.paintImageXObject:
      case OPS.paintInlineImageXObject:
        add(matrix,undefined,false,args[0])
        break
      case OPS.paintInlineImageXObjectGroup:
        for (const entry of args[1]) add(transform(entry.transform))
        break
      case OPS.paintImageXObjectRepeat: {
        const [id,sx,sy,coords] = args
        for (let j=0; j<coords.length; j+=2) add(transform([sx,0,0,sy,coords[j],coords[j+1]]),undefined,false,id)
        break
      }
      case OPS.constructPath:
        if (args[2] && args[0] !== OPS.endPath) add(matrix,args[2],true)
    }
    if (boxes.length > 600) return []
  }
  return boxes.filter(box => {
    const w = box.right-box.left, h = box.bottom-box.top
    return w >= 22 && h >= 16 && w*h >= 850 &&
      !lines.some(l => l.right > box.left && l.left < box.right &&
        l.top > box.top+1 && l.top-l.em*.8 < box.bottom-1)
  }).sort((a,b) => a.top-b.top || a.left-b.left)
}

export async function raster(page, viewport, box, max = 1600) {
  const {left,top,width,height,raw} = box
  const scale = Math.min(3,max/Math.max(width,height))
  const canvas = document.createElement('canvas')
  try {
    canvas.width = Math.ceil(width*scale)
    canvas.height = Math.ceil(height*scale)
    const objects = typeof raw === 'string' && raw.startsWith('g_') ? page.commonObjs : page.objs
    const data = typeof raw === 'string' ? objects.has(raw) && objects.get(raw) : raw
    if (data?.bitmap?.width && Math.abs(data.width/data.height-width/height)<.01) {
      canvas.getContext('2d').drawImage(data.bitmap,0,0,canvas.width,canvas.height)
    } else {
      await page.render({ canvas, viewport, transform:[scale,0,0,scale,-left*scale,-top*scale] }).promise
    }
    return await new Promise(resolve => canvas.toBlob(resolve,'image/webp',.94))
  } finally {
    canvas.width = canvas.height = 0
  }
}

export async function illustrations(page,viewport,ops,lines) {
  const images = []
  for (const box of regions(ops,viewport,lines)) {
    const pad = box.vector ? 2 : 0
    const left = Math.max(0,box.left-pad), top = Math.max(0,box.top-pad)
    const width = Math.min(viewport.width,box.right+pad)-left
    const height = Math.min(viewport.height,box.bottom+pad)-top
    const blob = await raster(page,viewport,{left,top,width,height,raw:box.raw}).catch(() => null)
    if (blob) images.push({left,top,width,height,blob})
  }
  return images
}
