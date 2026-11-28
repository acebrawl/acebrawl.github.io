import type { InputPayload } from '@ace-brawl/shared';

export interface InputSnapshot extends InputPayload {}

/**
 * Tracks the virtual mouse-aim cursor and keyboard state. Renderer-agnostic:
 * it only reads DOM events and produces a plain input payload.
 */
export class InputManager {
  private cursorX = 0;
  private cursorY = 0;
  private readonly keys = new Set<string>();
  private mouseDown = false;
  zoom = false;
  enabled = true;

  private readonly onMouseMove = (e: MouseEvent): void => {
    if (!this.enabled) return;
    const x = (e.clientX / window.innerWidth) * 2 - 1;
    const y = -((e.clientY / window.innerHeight) * 2 - 1);
    this.cursorX = Math.max(-0.96, Math.min(0.96, x));
    this.cursorY = Math.max(-0.96, Math.min(0.96, y));
  };

  private readonly onMouseDown = (e: MouseEvent): void => {
    if (!this.enabled) return;
    if (e.button === 0) this.mouseDown = true;
    if (e.button === 2) this.zoom = true;
  };

  private readonly onMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) this.mouseDown = false;
    if (e.button === 2) this.zoom = false;
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (!this.enabled) return;
    const code = e.code;
    if (code === 'Space' || code.startsWith('Arrow')) e.preventDefault();
    this.keys.add(code);
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private readonly onBlur = (): void => {
    this.keys.clear();
    this.mouseDown = false;
    this.zoom = false;
  };

  private readonly onContextMenu = (e: Event): void => e.preventDefault();

  constructor(target: HTMLElement = document.body) {
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    target.addEventListener('contextmenu', this.onContextMenu);
  }

  /** Clears held keys/buttons so a pause cannot leak stale input on resume. */
  reset(): void {
    this.keys.clear();
    this.mouseDown = false;
    this.zoom = false;
  }

  /** Returns a freshly built payload. Call once per simulation frame. */
  sample(): InputPayload {
    const down = (code: string): boolean => this.keys.has(code);
    const throttle = (down('KeyW') || down('ArrowUp') ? 1 : 0) - (down('KeyS') || down('ArrowDown') ? 1 : 0);
    const roll = (down('KeyD') || down('ArrowRight') ? 1 : 0) - (down('KeyA') || down('ArrowLeft') ? 1 : 0);
    return {
      cursorX: this.cursorX,
      cursorY: this.cursorY,
      throttle,
      roll,
      boost: down('Space') || down('ShiftLeft') || down('ShiftRight'),
      fire: this.mouseDown,
    };
  }

  dispose(): void {
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    document.body.removeEventListener('contextmenu', this.onContextMenu);
  }
}
