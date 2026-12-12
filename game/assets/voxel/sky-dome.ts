import { createMeshBuilder } from '@forgeax/engine/geometry';
import { daySkyColor, nightSkyColor } from '../shared/sky-palette.ts';

export function createSkyDome(initialNightBlend: number) {
  const rows = 40, columns = 48;
  const positions: number[] = [], indices: number[] = [], day: number[] = [], night: number[] = [];
  for (let row=0; row<=rows; row++) {
    const latitude = Math.PI * (.5 - row / rows);
    const nightColor = nightSkyColor(latitude);
    for (let column=0; column<=columns; column++) {
      const longitude = column * Math.PI * 2 / columns;
      const x = Math.cos(latitude)*Math.sin(longitude), y = Math.sin(latitude), z = Math.cos(latitude)*Math.cos(longitude);
      positions.push(x,y,z);
      day.push(...daySkyColor(x,y,z),1);
      night.push(...nightColor,1);
      if (row===rows || column===columns) continue;
      const top = row*(columns+1)+column, bottom = top+columns+1;
      if (row>0) indices.push(top,bottom,top+1);
      if (row<rows-1) indices.push(top+1,bottom,bottom+1);
    }
  }
  const color = new Float32Array(day.length);
  function blend(nightAmount: number) {
    for (let i=0; i<color.length; i++) color[i] = day[i]! + (night[i]! - day[i]!) * nightAmount;
    return color;
  }
  return {
    mesh: createMeshBuilder({attributes:{position:new Float32Array(positions),color:blend(initialNightBlend)},indices}).build().unwrap(),
    blend,
  };
}
