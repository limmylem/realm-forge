import { describe, expect, it } from 'vitest';
import { BIOMES, Biome, isWaterBiome } from '../src/content/biomes';
import { DEPOSITS } from '../src/content/deposits';
import { MAP_SIZES } from '../src/content/mapSizes';
import { generateWorld } from '../src/core/world/generate';

const world = generateWorld('test-seed', 'small');

describe('world generation', () => {
  it('is deterministic for the same seed', () => {
    const again = generateWorld('test-seed', 'small');
    expect(again.biome).toEqual(world.biome);
    expect(again.elevation).toEqual(world.elevation);
    expect(again.river).toEqual(world.river);
    expect(again.deposit).toEqual(world.deposit);
    expect(again.province).toEqual(world.province);
    expect(again.provinces).toEqual(world.provinces);
  });

  it('differs for different seeds', () => {
    const other = generateWorld('another-seed', 'small');
    expect(other.biome).not.toEqual(world.biome);
  });

  it('has the size from the content table', () => {
    expect(world.width).toBe(MAP_SIZES.small.width);
    expect(world.height).toBe(MAP_SIZES.small.height);
    expect(world.grid.count).toBe(MAP_SIZES.small.width * MAP_SIZES.small.height);
  });

  it('has a sensible amount of land', () => {
    const share = world.landTiles / world.grid.count;
    expect(share).toBeGreaterThan(0.4);
    expect(share).toBeLessThan(0.65);
  });

  it('keeps the map edge as water', () => {
    for (let i = 0; i < world.grid.count; i++) {
      if (world.grid.onEdge(i)) expect(isWaterBiome(world.biome[i])).toBe(true);
    }
  });

  it('uses every kind of land', () => {
    const seen = new Set(world.biome);
    for (const b of [Biome.Grassland, Biome.Forest, Biome.Hills, Biome.Mountains, Biome.Coast, Biome.Sea]) {
      expect(seen.has(b)).toBe(true);
    }
  });

  it('only uses known biomes and deposits', () => {
    for (let i = 0; i < world.grid.count; i++) {
      expect(world.biome[i]).toBeLessThan(BIOMES.length);
      expect(world.deposit[i]).toBeLessThan(DEPOSITS.length);
      if (world.deposit[i]) expect(world.richness[i]).toBeGreaterThanOrEqual(1);
    }
  });

  it('drains every land tile to water', () => {
    for (let i = 0; i < world.grid.count; i++) {
      if (isWaterBiome(world.biome[i])) continue;
      let t = i;
      let steps = 0;
      while (!isWaterBiome(world.biome[t])) {
        t = world.downstream[t];
        expect(t).toBeGreaterThanOrEqual(0);
        if (++steps > world.grid.count) throw new Error('drainage loop');
      }
    }
  });

  it('has rivers that only run on land and flow downhill to neighbors', () => {
    let rivers = 0;
    for (let i = 0; i < world.grid.count; i++) {
      if (!world.river[i]) continue;
      rivers++;
      expect(isWaterBiome(world.biome[i])).toBe(false);
      const ds = world.downstream[i];
      expect(world.grid.distance(i, ds)).toBe(1);
    }
    expect(rivers).toBeGreaterThan(50);
  });

  it('puts every land tile in a province, and no water tile', () => {
    for (let i = 0; i < world.grid.count; i++) {
      if (isWaterBiome(world.biome[i])) expect(world.province[i]).toBe(-1);
      else expect(world.province[i]).toBeGreaterThanOrEqual(0);
    }
  });

  it('creates the target number of uniquely named provinces with land seats', () => {
    expect(world.provinces.length).toBe(MAP_SIZES.small.provinces);
    const names = new Set(world.provinces.map((p) => p.name));
    expect(names.size).toBe(world.provinces.length);
    let total = 0;
    for (const p of world.provinces) {
      expect(world.province[p.seat]).toBe(p.id);
      expect(p.tiles).toBeGreaterThan(0);
      total += p.tiles;
    }
    expect(total).toBe(world.landTiles);
  });

  it('keeps fertility in range and zero on water', () => {
    for (let i = 0; i < world.grid.count; i++) {
      expect(world.fertility[i]).toBeLessThanOrEqual(100);
      if (isWaterBiome(world.biome[i])) expect(world.fertility[i]).toBe(0);
    }
  });
});
