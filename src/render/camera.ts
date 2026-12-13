import type { Container } from 'pixi.js';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Where the player is looking: a center point in world pixels and a zoom factor. */
export class Camera {
  x = 0;
  y = 0;
  zoom = 1;
  minZoom = 0.05;
  maxZoom = 4;
  viewWidth = 1;
  viewHeight = 1;
  private worldWidth = 1;
  private worldHeight = 1;
  private readonly listeners = new Set<() => void>();

  setWorldSize(width: number, height: number): void {
    this.worldWidth = width;
    this.worldHeight = height;
    this.updateLimits();
  }

  setViewSize(width: number, height: number): void {
    this.viewWidth = Math.max(1, width);
    this.viewHeight = Math.max(1, height);
    this.updateLimits();
  }

  /** Shows the whole map. */
  fitWorld(): void {
    this.x = this.worldWidth / 2;
    this.y = this.worldHeight / 2;
    this.zoom = this.minZoom;
    this.changed();
  }

  centerOn(x: number, y: number): void {
    this.x = x;
    this.y = y;
    this.changed();
  }

  setZoom(zoom: number): void {
    this.zoom = zoom;
    this.changed();
  }

  /** Moves the view by a distance in screen pixels. */
  pan(dxScreen: number, dyScreen: number): void {
    this.x -= dxScreen / this.zoom;
    this.y -= dyScreen / this.zoom;
    this.changed();
  }

  /** Zooms by a factor while keeping the point under the cursor still. */
  zoomAt(screenX: number, screenY: number, factor: number): void {
    const before = this.screenToWorld(screenX, screenY);
    this.zoom = Math.min(this.maxZoom, Math.max(this.minZoom, this.zoom * factor));
    const after = this.screenToWorld(screenX, screenY);
    this.x += before.x - after.x;
    this.y += before.y - after.y;
    this.changed();
  }

  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return {
      x: this.x + (sx - this.viewWidth / 2) / this.zoom,
      y: this.y + (sy - this.viewHeight / 2) / this.zoom,
    };
  }

  /** The part of the world that is on screen, in world pixels. */
  visibleRect(): Rect {
    const w = this.viewWidth / this.zoom;
    const h = this.viewHeight / this.zoom;
    return { x: this.x - w / 2, y: this.y - h / 2, width: w, height: h };
  }

  /** Positions a container so it shows the world through this camera. */
  apply(target: Container): void {
    target.scale.set(this.zoom);
    target.position.set(this.viewWidth / 2 - this.x * this.zoom, this.viewHeight / 2 - this.y * this.zoom);
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private updateLimits(): void {
    this.minZoom = Math.min(this.viewWidth / this.worldWidth, this.viewHeight / this.worldHeight) * 0.92;
    this.maxZoom = Math.max(this.minZoom * 2, 3);
    this.changed();
  }

  private changed(): void {
    this.zoom = Math.min(this.maxZoom, Math.max(this.minZoom, this.zoom));
    // Keep the map center on screen.
    this.x = Math.min(this.worldWidth, Math.max(0, this.x));
    this.y = Math.min(this.worldHeight, Math.max(0, this.y));
    for (const l of this.listeners) l();
  }
}
