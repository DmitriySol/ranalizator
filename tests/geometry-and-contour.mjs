import assert from 'node:assert/strict';
import { test } from 'node:test';
import { polygonArea, distance } from '../src/utils/geometry.ts';
import { autoDetectWound } from '../src/utils/imageProcessing.ts';

test('100 × 100 px at 50 px/cm represents 4 cm², in either winding', () => {
  const shape = [{x:0,y:0},{x:100,y:0},{x:100,y:100},{x:0,y:100}];
  const scale = 2 / distance(shape[0], shape[1]);
  assert.equal(polygonArea(shape) * scale ** 2, 4);
  assert.equal(polygonArea(shape.reverse()) * scale ** 2, 4);
  assert.equal(polygonArea(shape.slice(0, 2)), 0);
});

function detect(rectangle) {
  const width = 120, height = 120;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const inside = rectangle && x >= 40 && x < 80 && y >= 40 && y < 80;
      data.set(inside ? [170,35,45,255] : [215,175,155,255], (y * width + x) * 4);
    }
  }
  const ctx = { save(){}, restore(){}, translate(){}, rotate(){}, scale(){}, drawImage(){},
    getImageData(){ return { width, height, data }; } };
  globalThis.document = { createElement(){ return { getContext(){ return ctx; } }; } };
  try {
    return autoDetectWound({naturalWidth:width, naturalHeight:height},
      {rotation:0,flipH:false,flipV:false,brightness:1,contrast:1});
  } finally { delete globalThis.document; }
}

test('homogeneous synthetic image has no contour', () => assert.equal(detect(false), null));
test('a centered 40 × 40 contrasting patch yields its outer boundary', () => {
  const result = detect(true);
  assert.ok(result);
  assert.ok(result.pixelCount >= 1500 && result.pixelCount <= 1600);
  assert.ok(polygonArea(result.points) >= 1400 && polygonArea(result.points) <= 1600);
});
